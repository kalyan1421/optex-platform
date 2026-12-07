import { ConflictException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { paginated, pageRange, resolveSort, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import type { AdminReviewsQueryDto } from './dto/admin-reviews-query.dto';
import { AuditLogService } from '../audit-log/audit-log.service';
import type { AuthUser } from '../../auth/auth-user';
import type { CreateReviewDto } from './dto/create-review.dto';
import type { UpdateReviewDto } from './dto/update-review.dto';
import {
  DEFAULT_REVIEW_STATUS,
  REVIEW_STATUSES,
  type AdminReviewDto,
  type ProductReviewsResponseDto,
  type ReviewDto,
  type ReviewStatus,
} from './dto/review.dto';

/** Columns selected from `product_reviews`. Mirrors the schema exactly. */
const REVIEW_COLUMNS =
  'id, product_id, customer_id, rating, body, status, admin_reply, verified_purchase, created_at';

/**
 * Most approved reviews returned for one product (F-14).
 *
 * This list is server-rendered on the PDP for every visitor, and used to be
 * unbounded — a popular frame with thousands of reviews would pull every row
 * into Node on every page view. A page of 50 is more than anyone scrolls, and
 * the aggregate no longer depends on having them all (see below).
 */
const MAX_PRODUCT_REVIEWS = 50;

/** As `REVIEW_COLUMNS`, plus the author and product names the admin table shows. */
const ADMIN_REVIEW_COLUMNS = `${REVIEW_COLUMNS}, customer:customers(full_name), product:products(name)`;

/** Shape Supabase returns for the admin joins, before flattening to `*_name`. */
type RawAdminReviewRow = ReviewDto & {
  customer: { full_name: string | null } | { full_name: string | null }[] | null;
  product: { name: string } | { name: string }[] | null;
};

/** Postgres unique-violation code, raised on the duplicate-review constraint. */
const PG_UNIQUE_VIOLATION = '23505';

/**
 * REVIEWS domain logic.
 *
 * The service-role client bypasses RLS, so ownership is enforced here in code:
 * a customer review's `customer_id` references `customers.id`, which is resolved
 * from the caller's `auth_user_id` (the JWT `user.id`) before any write. The
 * public read path only ever returns `approved` reviews.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * Lists approved reviews for a product plus an aggregate
   * `{ averageRating, count }`. Public — no auth, no pending/flagged rows.
   */
  async listApprovedForProduct(productId: string): Promise<ProductReviewsResponseDto> {
    // F-14: the aggregate no longer comes from summing the returned rows in
    // Node, which is what forced this query to be unbounded. `products`
    // carries a trigger-maintained `rating_avg` / `rating_count` (migration
    // 0024), so the numbers stay correct across the whole review set while the
    // list itself is capped.
    const [reviewsRes, productRes] = await Promise.all([
      this.supabase.client
        .from('product_reviews')
        .select(REVIEW_COLUMNS)
        .eq('product_id', productId)
        .eq('status', 'approved')
        .order('created_at', { ascending: false })
        .limit(MAX_PRODUCT_REVIEWS),
      this.supabase.client
        .from('products')
        .select('rating_avg, rating_count')
        .eq('id', productId)
        .maybeSingle<{ rating_avg: number | null; rating_count: number }>(),
    ]);

    if (reviewsRes.error) {
      throw new InternalServerErrorException('Failed to load reviews');
    }

    const reviews = (reviewsRes.data ?? []) as ReviewDto[];

    // Falling back to the fetched rows keeps this correct if the product row is
    // missing — and means the endpoint degrades rather than lying about zero.
    const aggregate = productRes.data
      ? {
          averageRating: productRes.data.rating_avg,
          count: productRes.data.rating_count,
        }
      : {
          averageRating:
            reviews.length === 0
              ? null
              : Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10,
          count: reviews.length,
        };

    return { reviews, aggregate };
  }

  /**
   * Creates a review for `productId` authored by the caller. The review is
   * inserted with `status = 'pending'` (schema default) so it is held for
   * moderation. A customer may only review a given product once — a second
   * attempt raises `ConflictException`.
   *
   * NOTE: `dto.title` is intentionally dropped — there is no `title` column.
   */
  async createForProduct(
    user: AuthUser,
    productId: string,
    dto: CreateReviewDto,
  ): Promise<ReviewDto> {
    const customerId = await this.resolveCustomerId(user);

    // Defensive duplicate check (in addition to any DB constraint): one review
    // per customer per product.
    const { data: existing, error: existingError } = await this.supabase.client
      .from('product_reviews')
      .select('id')
      .eq('product_id', productId)
      .eq('customer_id', customerId)
      .maybeSingle<{ id: string }>();

    if (existingError) {
      throw new InternalServerErrorException('Failed to check existing review');
    }
    if (existing) {
      throw new ConflictException('You have already reviewed this product');
    }

    const { data, error } = await this.supabase.client
      .from('product_reviews')
      .insert({
        product_id: productId,
        customer_id: customerId,
        rating: dto.rating,
        body: dto.body ?? null,
        status: DEFAULT_REVIEW_STATUS,
      })
      .select(REVIEW_COLUMNS)
      .single<ReviewDto>();

    if (error) {
      // Race-safe fallback if a unique constraint exists on (product, customer).
      if (error.code === PG_UNIQUE_VIOLATION) {
        throw new ConflictException('You have already reviewed this product');
      }
      throw new InternalServerErrorException('Failed to create review');
    }
    if (!data) {
      throw new InternalServerErrorException('Failed to create review');
    }

    return data;
  }

  /**
   * Lists reviews for the admin panel, optionally filtered by moderation
   * `status`. Returns every status when no filter is supplied.
   */
  async listForAdmin(q: AdminReviewsQueryDto): Promise<Paginated<AdminReviewDto>> {
    // Wave 3: server-side pages replace F-14's `.limit(500)` cap.
    const { page, pageSize, from, to } = pageRange(q.page, q.pageSize);
    const sort = resolveSort(
      q.sort,
      { created_at: 'created_at', rating: 'rating' },
      'created_at',
      q.sortDir,
    );
    let query = this.supabase.client
      .from('product_reviews')
      .select(ADMIN_REVIEW_COLUMNS, { count: 'exact' })
      .order(sort.column, { ascending: sort.ascending })
      .order('id', { ascending: true });

    // An out-of-enum status is ignored (no filter), as before.
    const status = REVIEW_STATUSES.includes(q.status as ReviewStatus)
      ? (q.status as ReviewStatus)
      : undefined;
    if (status) query = query.eq('status', status);
    if (q.rating) query = query.eq('rating', q.rating);

    // Search the review text and the product name (resolved to ids first,
    // since PostgREST cannot OR across an embed).
    const term = sanitizeSearchTerm(q.search);
    if (q.search?.trim() && !term) return paginated([], page, pageSize, 0);
    if (term) {
      const clauses = [`body.ilike.*${term}*`];
      const { data: products, error: productError } = await this.supabase.client
        .from('products')
        .select('id')
        .ilike('name', `%${term}%`)
        .limit(200);
      if (productError) throw toHttpException(productError);
      const ids = ((products ?? []) as { id: string }[]).map((p) => p.id);
      if (ids.length > 0) clauses.push(`product_id.in.(${ids.join(',')})`);
      query = query.or(clauses.join(','));
    }

    const { data, error, count } = await query.range(from, to);

    if (error) {
      throw new InternalServerErrorException('Failed to load reviews');
    }

    // PostgREST returns an embedded to-one join as either an object or a
    // single-element array depending on how it infers the relationship, so
    // normalise both shapes before flattening to `*_name`.
    const rows = ((data ?? []) as unknown as RawAdminReviewRow[]).map((row) => {
      const { customer, product, ...review } = row;
      const customerRow = Array.isArray(customer) ? (customer[0] ?? null) : customer;
      const productRow = Array.isArray(product) ? (product[0] ?? null) : product;

      return {
        ...review,
        customer_name: customerRow?.full_name ?? null,
        product_name: productRow?.name ?? null,
      };
    });
    return paginated(rows, page, pageSize, count);
  }

  /**
   * Moderates a review: approve / flag (via `status`) and/or set an
   * `admin_reply`. Only the fields present on the DTO are written. Throws
   * `ConflictException` if the review id does not exist.
   */
  async moderate(id: string, dto: UpdateReviewDto, actorUser: AuthUser): Promise<ReviewDto> {
    const patch: { status?: ReviewStatus; admin_reply?: string | null } = {};
    if (dto.status !== undefined) patch.status = dto.status;
    if (dto.admin_reply !== undefined) {
      // Treat an empty reply as clearing the field.
      patch.admin_reply = dto.admin_reply === '' ? null : dto.admin_reply;
    }

    const { data, error } = await this.supabase.client
      .from('product_reviews')
      .update(patch)
      .eq('id', id)
      .select(REVIEW_COLUMNS)
      .maybeSingle<ReviewDto>();

    if (error) {
      throw new InternalServerErrorException('Failed to update review');
    }
    if (!data) {
      throw new ConflictException('Review not found');
    }

    await this.auditLog.record({
      actor: actorUser,
      action: 'reviews.moderate',
      resourceType: 'product_reviews',
      resourceId: id,
      after: data,
    });
    return data;
  }

  /**
   * Resolves the caller's `customers.id` from their `auth_user_id` (the JWT
   * subject). Reviews reference `customers.id`, not the auth user directly, so
   * this hop is required before any write.
   */
  private async resolveCustomerId(user: AuthUser): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new InternalServerErrorException('Failed to resolve customer');
    }
    if (!data) {
      // The customers row is created by trigger on signup; if missing the
      // caller cannot own a review. Surface as conflict rather than 500.
      throw new ConflictException('Customer profile not found');
    }

    return data.id;
  }
}
