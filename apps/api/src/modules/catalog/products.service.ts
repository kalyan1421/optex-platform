import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { escapeForPostgrestFilter } from '../../common/postgrest';
import { assertImageUpload } from '../../common/image-upload';
import { makeImageVariants } from '../../common/image-resize';
import { POSTGREST_MAX_ROWS } from '../../common/read-all-pages';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type { AuthUser } from '../../auth/auth-user';
import { CreateProductDto } from './dto/create-product.dto';
import { AdminProductQueryDto, ProductQueryDto, ProductSort } from './dto/product-query.dto';
import { sanitizeSearchTerm } from '../../common/search-term';
import { SearchQueryDto } from './dto/search-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';

/** Storage bucket holding product gallery images (see migration 0003). */
const PRODUCT_IMAGES_BUCKET = 'product-images';

/** Full-text config matching the generated `search_tsv` column. */
const TSV_CONFIG = 'simple';

/**
 * `products.image_variants` (migration 0099): per main image URL, the URL of
 * each size — `original`, `1200`, `800`, `400`, `200`.
 */
export type ImageVariants = Record<string, Record<string, string>>;

/** Shape of an uploaded multipart file (subset of Express.Multer.File). */
export interface UploadedImage {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** A single product row as returned by Supabase (`select('*')`). */
export type ProductRow = Record<string, unknown> & {
  id: string;
  slug: string;
  category_id: string | null;
  images: string[];
  is_active: boolean;
};

/** Paginated envelope returned by list/search endpoints. */
export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Product ids per inventory lookup in `withAvailability`. 40 keeps the
 * echoed `Content-Location` header (~45 bytes per encoded UUID) under 2 KB.
 */
const AVAILABILITY_ID_CHUNK = 40;

/** Loosely-typed UUID v4 / v1 matcher used to distinguish id from slug. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Catalog read/write logic for products. Uses the service-role Supabase client
 * (RLS-bypassing); public reads are constrained to active products in code.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * Paginated, filtered list of active products.
   * Returns `{ items, total, page, limit }`.
   */
  /**
   * Product list for the admin panel, including deactivated rows (gap G-2).
   * `list` is the public catalogue and must stay active-only.
   */
  async listForAdmin(query: AdminProductQueryDto): Promise<Paginated<ProductRow>> {
    const { page, limit } = query;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let builder = this.supabase.client.from('products').select('*', { count: 'exact' });
    // Admin search: name, SKU or brand. Sanitised so the term can never add a
    // clause to the `or=(…)` filter. Active AND inactive products are listed.
    const term = sanitizeSearchTerm(query.search);
    if (term) {
      builder = builder.or(`name.ilike.*${term}*,sku.ilike.*${term}*,brand.ilike.*${term}*`);
    }

    // `id` breaks ties: rows sharing a sort value (a migration or a CSV import
    // inserts many with one created_at; every launch frame costs KES 3,500)
    // came back in no fixed order, so offset pages repeated some products and
    // skipped others. The admin list showed it as duplicate React keys.
    const { data, error, count } = await builder
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (error) throw toHttpException(error);

    return {
      items: await this.withAvailability((data ?? []) as ProductRow[]),
      total: count ?? 0,
      page,
      limit,
    };
  }

  /**
   * Builds the filtered, active-only base query for the public catalogue.
   * Returns `null` when a category slug was supplied that resolves to nothing,
   * which the caller must surface as an empty page rather than an unfiltered
   * one.
   *
   * Extracted because `list` may need the query twice: a curated homepage
   * request runs the pinned-products query first and, when nothing is pinned,
   * falls back to the uncurated list. A PostgREST builder cannot be reused
   * after it has been awaited, so each attempt needs a fresh one.
   *
   * Deliberately NOT async, and it takes an already-resolved `categoryId`.
   * PostgREST builders are thenables, so `await someAsyncFn()` returning one
   * executes the query instead of handing back the builder — which is exactly
   * how the first draft of this broke. Keeping it synchronous makes that
   * mistake unrepresentable, and resolving the category once in the caller
   * avoids a second lookup on the fallback path.
   */
  private buildListQuery(query: ProductQueryDto, categoryId: string | null) {
    let builder = this.supabase.client
      .from('products')
      .select('*', { count: 'exact' })
      .eq('is_active', true);

    if (query.brand) builder = builder.eq('brand', query.brand);
    if (query.shape) builder = builder.eq('frame_shape', query.shape);
    if (query.gender) builder = builder.eq('gender', query.gender);
    if (query.material) builder = builder.eq('frame_material', query.material);
    if (query.minPrice !== undefined) builder = builder.gte('price_kes', query.minPrice);
    if (query.maxPrice !== undefined) builder = builder.lte('price_kes', query.maxPrice);
    if (categoryId) builder = builder.eq('category_id', categoryId);

    return builder;
  }

  async list(query: ProductQueryDto): Promise<Paginated<ProductRow>> {
    const { page, limit } = query;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const empty = { items: [], total: 0, page, limit };

    let categoryId: string | null = null;
    if (query.category) {
      categoryId = await this.resolveCategoryId(query.category);
      if (!categoryId) return empty;
    }

    // Homepage curation (migration 0041). `featured`/`trending` are an
    // OVERRIDE rather than an ordinary filter: a catalogue where nobody has
    // flagged anything yet must still render a populated homepage, so an
    // empty curated result falls through to the uncurated list below. That
    // also makes un-flagging every product a safe way back, rather than a way
    // to blank three sections of a live site.
    const curationColumn = query.featured ? 'is_featured' : query.trending ? 'is_trending' : null;

    if (curationColumn) {
      const { data, error, count } = await this.buildListQuery(query, categoryId)
        .eq(curationColumn, true)
        .order('homepage_sort', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to);

      if (error) throw toHttpException(error);

      // `count` is the number of pinned products across EVERY page (PostgREST
      // reports it even when the requested page is empty), so it — not this
      // page's length — says whether the section has anything pinned. Keying
      // the fallback on the page length handed page 2 of a fully pinned
      // section the uncurated catalogue: `featured&limit=4&page=2` with
      // exactly four pinned products returned unrelated, partly duplicate
      // products instead of an empty page.
      if ((count ?? 0) > 0 || (data ?? []).length > 0) {
        return {
          items: await this.withAvailability((data ?? []) as ProductRow[]),
          total: count ?? 0,
          page,
          limit,
        };
      }
      // Nothing pinned for this section at all — fall through to newest-first.
    }

    const builder = this.buildListQuery(query, categoryId);

    // `ProductSort.Featured` had sat in the DTO enum unimplemented, silently
    // behaving as Newest. Migration 0041 gives it a column to mean something:
    // staff-chosen order first, newest-first within ties. It orders without
    // filtering, which is what the category-tabbed "Featured Collection"
    // needs — admin influence over what surfaces first in each tab, without
    // hiding the rest of the category.
    const sorted =
      query.sort === ProductSort.PriceAsc
        ? builder.order('price_kes', { ascending: true })
        : query.sort === ProductSort.PriceDesc
          ? builder.order('price_kes', { ascending: false })
          : query.sort === ProductSort.Featured
            ? builder
                .order('homepage_sort', { ascending: true, nullsFirst: false })
                .order('created_at', { ascending: false })
            : builder.order('created_at', { ascending: false });

    // `id` last, so ties (same price, same created_at) page deterministically.
    const { data, error, count } = await sorted.order('id', { ascending: false }).range(from, to);
    if (error) throw toHttpException(error);

    return {
      items: await this.withAvailability((data ?? []) as ProductRow[]),
      total: count ?? 0,
      page,
      limit,
    };
  }

  /**
   * Full-text search over active products using the `search_tsv` column.
   * Falls back to an ilike match on name/brand when the tsv search yields
   * nothing (e.g. partial-token queries).
   */
  async search(query: SearchQueryDto): Promise<Paginated<ProductRow>> {
    const { page, limit } = query;
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const q = query.q.trim();

    if (!q) {
      return { items: [], total: 0, page, limit };
    }

    // Primary: websearch full-text query against the generated tsvector.
    const {
      data: tsData,
      error: tsError,
      count: tsCount,
    } = await this.supabase.client
      .from('products')
      .select('*', { count: 'exact' })
      .eq('is_active', true)
      .textSearch('search_tsv', q, { type: 'websearch', config: TSV_CONFIG })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (tsError) throw toHttpException(tsError);

    if ((tsCount ?? 0) > 0) {
      return {
        items: await this.withAvailability((tsData ?? []) as ProductRow[]),
        total: tsCount ?? 0,
        page,
        limit,
      };
    }

    // Fallback: ilike on name/brand for partial or no-tsv matches. The search
    // term is escaped because it lands inside a PostgREST `or(...)` filter —
    // see `escapeForPostgrestFilter` for what that has to defend against
    // (same class as CODE-REVIEW C-2).
    const safe = escapeForPostgrestFilter(q);
    const pattern = `%${safe}%`;
    const {
      data: ilData,
      error: ilError,
      count: ilCount,
    } = await this.supabase.client
      .from('products')
      .select('*', { count: 'exact' })
      .eq('is_active', true)
      .or(`name.ilike.${pattern},brand.ilike.${pattern}`)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (ilError) throw toHttpException(ilError);

    return {
      items: await this.withAvailability((ilData ?? []) as ProductRow[]),
      total: ilCount ?? 0,
      page,
      limit,
    };
  }

  /**
   * Single active product by slug. Throws `NotFoundException` if it is missing
   * or inactive.
   */
  async findBySlug(slug: string): Promise<ProductRow> {
    const { data, error } = await this.supabase.client
      .from('products')
      .select('*')
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();

    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException(`Product "${slug}" not found`);
    const [product] = await this.withAvailability([data as ProductRow]);
    return product;
  }

  /** Add a non-authoritative stock hint for storefront availability messaging. */
  private async withAvailability(products: ProductRow[]): Promise<ProductRow[]> {
    if (products.length === 0) return products;
    const ids = products.map((product) => product.id);

    // Chunked, not one `in.(…)` over every id. PostgREST echoes the whole
    // query string back in its `Content-Location` response header, so 100
    // UUIDs (the admin list's page size) make a ~4.5 KB header — larger than
    // the gateway's response-header buffer. Kong then answers 502 "invalid
    // response from the upstream server", which surfaced as a 503 on
    // `GET /products/admin/all` and an unusable admin Products page as soon
    // as the catalogue passed ~85 rows.
    const rows: { product_id: string; stock: number }[] = [];
    for (let i = 0; i < ids.length; i += AVAILABILITY_ID_CHUNK) {
      const batch = ids.slice(i, i + AVAILABILITY_ID_CHUNK);
      // Paged, in the table's key order. A product has one `inventory` row
      // per branch, so 40 products × 28 branches is 1,120 rows: past the row
      // cap, and one read dropped the tail without saying so, under-counting
      // stock for the products it held.
      for (let offset = 0; ; offset += POSTGREST_MAX_ROWS) {
        const { data, error } = await this.supabase.client
          .from('inventory')
          .select('product_id, stock')
          .in('product_id', batch)
          .order('product_id', { ascending: true })
          .order('branch_id', { ascending: true })
          .range(offset, offset + POSTGREST_MAX_ROWS - 1);
        if (error) throw toHttpException(error);
        const page = (data ?? []) as { product_id: string; stock: number }[];
        rows.push(...page);
        if (page.length < POSTGREST_MAX_ROWS) break;
      }
    }

    const totals = new Map<string, number>();
    for (const row of rows) {
      const productId = String((row as { product_id: string }).product_id);
      totals.set(
        productId,
        (totals.get(productId) ?? 0) + Number((row as { stock: number }).stock),
      );
    }

    return products.map((product) => ({
      ...product,
      // null means the catalogue has no inventory rows yet; do not falsely
      // label a product out of stock while the inventory import is pending.
      available_stock: totals.has(product.id) ? totals.get(product.id) : null,
    }));
  }

  /**
   * Up to 8 active products in the same category as the given product,
   * excluding the product itself.
   */
  async related(id: string): Promise<ProductRow[]> {
    const { data: self, error: selfError } = await this.supabase.client
      .from('products')
      .select('id, category_id')
      .eq('id', id)
      .maybeSingle();

    if (selfError) throw toHttpException(selfError);
    if (!self) throw new NotFoundException(`Product "${id}" not found`);

    const categoryId = (self as { category_id: string | null }).category_id;
    if (!categoryId) return [];

    const { data, error } = await this.supabase.client
      .from('products')
      .select('*')
      .eq('is_active', true)
      .eq('category_id', categoryId)
      .neq('id', id)
      .order('created_at', { ascending: false })
      .limit(8);

    if (error) throw toHttpException(error);
    return (data ?? []) as ProductRow[];
  }

  /** Create a product (admin). */
  async create(dto: CreateProductDto, actorUser: AuthUser): Promise<ProductRow> {
    const { data, error } = await this.supabase.client
      .from('products')
      .insert(dto)
      .select('*')
      .single();

    if (error) throw toHttpException(error);
    const created = data as ProductRow;
    await this.auditLog.record({
      actor: actorUser,
      action: 'products.create',
      resourceType: 'products',
      resourceId: created.id,
      after: created,
    });
    return created;
  }

  /** Patch a product (admin). Throws if the product does not exist. */
  async update(id: string, dto: UpdateProductDto, actorUser: AuthUser): Promise<ProductRow> {
    const { data, error } = await this.supabase.client
      .from('products')
      .update(dto)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException(`Product "${id}" not found`);
    const updated = data as ProductRow;
    await this.auditLog.record({
      actor: actorUser,
      action: 'products.update',
      resourceType: 'products',
      resourceId: id,
      after: updated,
    });
    return updated;
  }

  /**
   * Soft-delete a product by flipping `is_active` to false (the table has an
   * `is_active` column, so we never hard-delete and lose order-item history).
   */
  async remove(id: string, actorUser: AuthUser): Promise<{ id: string; is_active: boolean }> {
    const { data, error } = await this.supabase.client
      .from('products')
      .update({ is_active: false })
      .eq('id', id)
      .select('id, is_active')
      .maybeSingle();

    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException(`Product "${id}" not found`);
    await this.auditLog.record({
      actor: actorUser,
      action: 'products.deactivate',
      resourceType: 'products',
      resourceId: id,
    });
    return data as { id: string; is_active: boolean };
  }

  /**
   * Upload an image to the `product-images` bucket, append its public URL to
   * the product's `images` array, and return the persisted product plus URL.
   */
  async addImage(
    id: string,
    file: UploadedImage,
    actorUser: AuthUser,
  ): Promise<{ url: string; product: ProductRow }> {
    // Size, allow-list and magic bytes (common/image-upload.ts).
    const image = assertImageUpload(file);

    // Confirm the product exists and grab its current images.
    const { data: existing, error: fetchError } = await this.supabase.client
      .from('products')
      .select('id, images, image_variants')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) throw toHttpException(fetchError);
    if (!existing) throw new NotFoundException(`Product "${id}" not found`);

    // SPEC-12 B: WebP copies at 1200/800/400/200 px. Resized before anything
    // is uploaded, so an unreadable image fails without leaving objects behind.
    const variants = await makeImageVariants(file.buffer);

    const stem = `${id}/${Date.now()}-${this.randomToken()}`;
    const bucket = this.supabase.client.storage.from(PRODUCT_IMAGES_BUCKET);
    const uploads: { path: string; body: Buffer; contentType: string; key: string }[] = [
      // The original is kept as uploaded (re-crops, future sizes).
      {
        path: `${stem}.${image.extension}`,
        body: file.buffer,
        contentType: image.mime,
        key: 'original',
      },
      ...variants.map((v) => ({
        path: `${stem}-${v.width}.webp`,
        body: v.buffer,
        contentType: 'image/webp',
        key: String(v.width),
      })),
    ];

    const sizes: Record<string, string> = {};
    for (const u of uploads) {
      const { error: uploadError } = await bucket.upload(u.path, u.body, {
        contentType: u.contentType,
        upsert: false,
      });
      if (uploadError) {
        // Best effort: do not leave half a set of sizes in the public bucket.
        const done = uploads.filter((x) => sizes[x.key]).map((x) => x.path);
        if (done.length) await bucket.remove(done).catch(() => undefined);
        throw toHttpException(uploadError);
      }
      sizes[u.key] = bucket.getPublicUrl(u.path).data.publicUrl;
    }

    const publicUrl = sizes['1200'];
    const row = existing as { images: string[] | null; image_variants: ImageVariants | null };
    const nextImages = [...(row.images ?? []), publicUrl];
    const nextVariants: ImageVariants = { ...(row.image_variants ?? {}), [publicUrl]: sizes };

    const { data: updated, error: updateError } = await this.supabase.client
      .from('products')
      .update({ images: nextImages, image_variants: nextVariants })
      .eq('id', id)
      .select('*')
      .single();

    if (updateError) throw toHttpException(updateError);

    await this.auditLog.record({
      actor: actorUser,
      action: 'products.image_upload',
      resourceType: 'products',
      resourceId: id,
      metadata: { url: publicUrl, sizes },
    });
    return { url: publicUrl, product: updated as ProductRow };
  }

  /** Resolve a category reference (slug or UUID) to its id, or null. */
  private async resolveCategoryId(ref: string): Promise<string | null> {
    if (UUID_RE.test(ref)) return ref;

    const { data, error } = await this.supabase.client
      .from('categories')
      .select('id')
      .eq('slug', ref)
      .maybeSingle();

    if (error) throw toHttpException(error);
    return data ? (data as { id: string }).id : null;
  }

  /** Short random token to avoid filename collisions within a product folder. */
  private randomToken(): string {
    return Math.random().toString(36).slice(2, 10);
  }
}
