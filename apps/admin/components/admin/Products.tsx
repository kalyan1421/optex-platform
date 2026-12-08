'use client';
import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  Eye,
  AlertTriangle,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  Star,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { Switch } from '../ui/switch';
import { api } from '../../lib/api';
import { ProductImportDialog } from './ProductImportDialog';
import { useCurrentUser } from '@/lib/user-context';
import { resolveProductImage } from '@/lib/product-image';
import { LoadError, errorMessage } from '@/lib/feedback';
import type {
  Product as AdminProduct,
  Category as DbCategory,
  UpdateProductInput,
} from '@optex/api-client';
import { TableSkeleton } from '../ui/table-skeleton';

type CategoryFilter = 'All' | string;

/** Shown when the frame has a try-on asset (`try_on_image_url`, migration 0086). */
function TryOnBadge({ url }: { url: string | null | undefined }) {
  if (!url) return null;
  return (
    <span
      className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-[#2E3192]"
      title={url}
    >
      Try-on ready
    </span>
  );
}

function StockBadge({ isActive }: { isActive: boolean }) {
  if (!isActive)
    return (
      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">
        Inactive
      </span>
    );
  return (
    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
      Active
    </span>
  );
}

/** The API caps `limit` at 100 per page. */
const PRODUCT_PAGE_SIZE = 100;

/**
 * Fetch every product, active or inactive, by walking the pages.
 *
 * `/products/admin/all` includes deactivated rows where the public list does
 * not. The grid searches and filters client-side, so a truncated first page
 * would silently hide products from the admin rather than showing fewer —
 * hence paging to exhaustion instead of requesting one oversized page.
 */
async function fetchAllProducts(): Promise<AdminProduct[]> {
  const all: AdminProduct[] = [];
  for (let page = 1; ; page += 1) {
    const res = await api.admin.products.listAll({ page, limit: PRODUCT_PAGE_SIZE });
    all.push(...res.items);
    if (all.length >= res.total || res.items.length === 0) break;
  }
  return all;
}

/**
 * Thumbnails that fail loudly-but-tidily.
 *
 * Some seeded rows still carry storefront-relative paths like
 * `/seed/executive_pro.png`, which resolve against the admin origin and 404.
 * A bare <img> renders those as the browser's broken-image glyph, which is
 * indistinguishable from an upload having failed — so swap in a caption
 * naming the problem instead.
 */
function ProductImageStrip({ images }: { images: string[] }) {
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  if (images.length === 0) {
    return <p className="text-muted-foreground text-sm">No images yet.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {images.map((src, i) =>
        broken[src] ? (
          <div
            key={`${src}-${i}`}
            title={src}
            className="flex h-14 w-14 flex-col items-center justify-center rounded-md border border-dashed bg-gray-50 px-1 text-center"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            <span className="mt-0.5 text-[9px] leading-tight text-gray-500">Missing</span>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${src}-${i}`}
            src={resolveProductImage(src)}
            alt=""
            title={src}
            onError={() => setBroken((b) => ({ ...b, [src]: true }))}
            className="h-14 w-14 rounded-md border object-cover"
          />
        ),
      )}
    </div>
  );
}

/**
 * Editable gallery: reorder, choose the primary image, and remove.
 *
 * `images[0]` is what every product card on the storefront renders, so
 * "primary" is not decorative — without a way to change it, a bad first
 * upload was previously unfixable from the admin panel.
 *
 * Reorder and removal mutate local state only and persist with "Save
 * Changes", unlike upload, which the API appends server-side the moment the
 * file lands. The caller renders a note saying so, because the two halves of
 * this control otherwise look like they commit at the same time.
 */
function ProductGalleryEditor({
  images,
  onChange,
  disabled,
}: {
  images: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  // Keyed by URL rather than index: reordering shifts every index, which would
  // move the "Missing" marker onto whichever image happened to take that slot.
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  if (images.length === 0) {
    return <p className="text-muted-foreground text-sm">No images yet.</p>;
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  }

  return (
    <div className="flex flex-wrap gap-3">
      {images.map((src, i) => (
        <div key={`${src}-${i}`} className="w-20">
          <div className="relative">
            {broken[src] ? (
              <div
                title={src}
                className="flex h-20 w-20 flex-col items-center justify-center rounded-md border border-dashed bg-gray-50 px-1 text-center"
              >
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                <span className="mt-0.5 text-[9px] leading-tight text-gray-500">Missing</span>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolveProductImage(src)}
                alt=""
                title={src}
                onError={() => setBroken((b) => ({ ...b, [src]: true }))}
                className="h-20 w-20 rounded-md border object-cover"
              />
            )}
            <button
              type="button"
              aria-label={`Remove image ${i + 1}`}
              disabled={disabled}
              onClick={() => onChange(images.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 rounded-full border bg-white p-0.5 text-gray-500 shadow-sm hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
            >
              <X className="h-3 w-3" />
            </button>
            {i === 0 && (
              <span className="absolute bottom-0 left-0 right-0 rounded-b-md bg-[#141776]/85 py-0.5 text-center text-[9px] font-medium text-white">
                Primary
              </span>
            )}
          </div>
          <div className="mt-1 flex items-center justify-center gap-0.5">
            <button
              type="button"
              aria-label={`Move image ${i + 1} earlier`}
              disabled={disabled || i === 0}
              onClick={() => move(i, i - 1)}
              className="rounded p-0.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Make image ${i + 1} the primary image`}
              disabled={disabled || i === 0}
              onClick={() => move(i, 0)}
              className="rounded p-0.5 text-gray-500 hover:bg-amber-50 hover:text-amber-600 disabled:opacity-30"
            >
              <Star className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={`Move image ${i + 1} later`}
              disabled={disabled || i === images.length - 1}
              onClick={() => move(i, i + 1)}
              className="rounded p-0.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function productImage(p: AdminProduct) {
  return resolveProductImage(p.images?.[0]);
}

/**
 * Read-only view of a product. The grid's eye icon rendered a button with no
 * `onClick`, so "view" did nothing at all; edit was the only way to see a
 * product's description, images or try-on URL, which meant opening a form just
 * to read a value.
 */
function ProductViewDialog({
  product,
  categoryName,
  onOpenChange,
  onEdit,
}: {
  product?: AdminProduct;
  categoryName: (id: string | null) => string;
  onOpenChange: (v: boolean) => void;
  /** Omitted for roles without products.write — the view is then read-only. */
  onEdit?: (p: AdminProduct) => void;
}) {
  return (
    <Dialog open={!!product} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product?.name ?? 'Product'}</DialogTitle>
          <DialogDescription className="font-mono">{product?.sku}</DialogDescription>
        </DialogHeader>
        {product && (
          <div className="space-y-5 py-1">
            <div className="flex flex-wrap items-center gap-2">
              <StockBadge isActive={product.is_active} />
              <TryOnBadge url={product.try_on_image_url} />
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                {categoryName(product.category_id)}
              </span>
            </div>

            <ProductImageStrip images={product.images ?? []} />

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs font-medium text-gray-500">Price</dt>
                <dd className="font-medium">KSh {Number(product.price_kes).toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-gray-500">Brand</dt>
                <dd>{product.brand || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-gray-500">Frame material</dt>
                <dd>{product.frame_material || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-gray-500">Frame shape</dt>
                <dd>{product.frame_shape || '—'}</dd>
              </div>
            </dl>

            <div>
              <h4 className="mb-1 text-xs font-medium text-gray-500">Description</h4>
              <p className="whitespace-pre-wrap text-sm">{product.description || '—'}</p>
            </div>

            <div className="space-y-1 border-t pt-4">
              <h4 className="text-xs font-medium text-gray-500">Product ID</h4>
              <p className="break-all font-mono text-xs text-gray-500">{product.id}</p>
            </div>

            <div className="flex justify-end gap-2">
              {onEdit && (
                <Button
                  variant="outline"
                  onClick={() => {
                    onEdit(product);
                    onOpenChange(false);
                  }}
                >
                  <Edit className="mr-1 h-4 w-4" />
                  Edit
                </Button>
              )}
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
  onSave,
  onImageUploaded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  product?: AdminProduct;
  categories: DbCategory[];
  onSave: (data: Partial<AdminProduct>) => void;
  /** Fired after a file upload persists server-side, so the parent's list reflects it immediately. */
  onImageUploaded?: () => void;
}) {
  const isEdit = !!product;

  const [name, setName] = useState(product?.name ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [categoryId, setCategoryId] = useState(product?.category_id ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [priceKes, setPriceKes] = useState(
    product?.price_kes != null ? String(product.price_kes) : '',
  );
  const [frameMaterial, setFrameMaterial] = useState(product?.frame_material ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [images, setImages] = useState<string[]>(product?.images ?? []);
  const [tryOnUrl, setTryOnUrl] = useState(product?.try_on_image_url ?? '');
  const [isActive, setIsActive] = useState(product?.is_active ?? true);
  const [isFeatured, setIsFeatured] = useState(product?.is_featured ?? false);
  const [isTrending, setIsTrending] = useState(product?.is_trending ?? false);
  // Empty means "no opinion" and is sent as null, which sorts last. Storing
  // '' rather than '0' keeps that distinct: 0 is a real, first-place position.
  const [homepageSort, setHomepageSort] = useState(
    product?.homepage_sort != null ? String(product.homepage_sort) : '',
  );
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [uploadError, setUploadError] = useState('');
  /**
   * ProductFormDialog is reused across products (only the `product` prop
   * changes, the component never remounts), so an upload started for one
   * product can resolve after the admin has switched to another. Bumping
   * this on every product change lets the async handler below detect that
   * its response is stale and drop it instead of overwriting the wrong
   * product's state.
   */
  const uploadTokenRef = useRef(0);

  useEffect(() => {
    setName(product?.name ?? '');
    setSku(product?.sku ?? '');
    setCategoryId(product?.category_id ?? '');
    setBrand(product?.brand ?? '');
    setPriceKes(product?.price_kes != null ? String(product.price_kes) : '');
    setFrameMaterial(product?.frame_material ?? '');
    setDescription(product?.description ?? '');
    setImages(product?.images ?? []);
    setTryOnUrl(product?.try_on_image_url ?? '');
    setIsActive(product?.is_active ?? true);
    setIsFeatured(product?.is_featured ?? false);
    setIsTrending(product?.is_trending ?? false);
    setHomepageSort(product?.homepage_sort != null ? String(product.homepage_sort) : '');
    setUploadError('');
    setUploading(false);
    setUploadProgress(null);
    uploadTokenRef.current += 1;
  }, [product]);

  /**
   * `addImage` persists the append server-side immediately — independent of
   * whether "Save Changes" is ever clicked — so this reloads `images` from
   * its response rather than guessing the new array client-side.
   *
   * Files upload ONE AT A TIME rather than in parallel or in a single
   * multi-file request. The endpoint appends to `products.images`, so
   * concurrent uploads race on the same array and the last response wins,
   * silently dropping the others. Sequential keeps the order the admin
   * picked and lets a mid-batch failure report which file broke while
   * keeping the ones already stored.
   */
  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !product) return;
    const token = uploadTokenRef.current;
    setUploading(true);
    setUploadError('');
    let done = 0;
    try {
      for (const file of files) {
        const result = await api.admin.products.uploadImage(product.id, file);
        if (uploadTokenRef.current !== token) return;
        setImages(result.product.images ?? []);
        done += 1;
        setUploadProgress({ done, total: files.length });
      }
      onImageUploaded?.();
    } catch (err) {
      if (uploadTokenRef.current !== token) return;
      const base = (err as Error)?.message ?? 'Could not upload the image.';
      setUploadError(
        files.length > 1
          ? `${base} (${done} of ${files.length} uploaded before this failed)`
          : base,
      );
      // Anything already stored is real and server-side, so surface it.
      if (done > 0) onImageUploaded?.();
    } finally {
      if (uploadTokenRef.current === token) {
        setUploading(false);
        setUploadProgress(null);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Product' : 'Add New Product'}</DialogTitle>
          <DialogDescription>
            Fill in all required fields to {isEdit ? 'update the' : 'add a new'} product.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="pname">Product Name *</Label>
              <Input
                id="pname"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ray-Ban Aviator"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="psku">SKU *</Label>
              <Input
                id="psku"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. RB-3025"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Category *</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pbrand">Brand</Label>
              <Input
                id="pbrand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Ray-Ban"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="pprice">Price (KES) *</Label>
              <Input
                id="pprice"
                type="number"
                value={priceKes}
                onChange={(e) => setPriceKes(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pmaterial">Frame Material</Label>
              <Input
                id="pmaterial"
                value={frameMaterial}
                onChange={(e) => setFrameMaterial(e.target.value)}
                placeholder="e.g. Acetate, Metal"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pdesc">Description</Label>
            <Textarea
              id="pdesc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Product description shown on PDP"
              rows={3}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Images</Label>
            <ProductGalleryEditor images={images} onChange={setImages} disabled={uploading} />
            {isEdit ? (
              <>
                <label className="flex w-fit cursor-pointer items-center gap-2 rounded-md border border-dashed border-gray-300 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50">
                  <Upload className="h-4 w-4" />
                  {uploading
                    ? uploadProgress
                      ? `Uploading ${uploadProgress.done} of ${uploadProgress.total}...`
                      : 'Uploading...'
                    : 'Upload images'}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={uploading}
                    onChange={handleFileSelected}
                  />
                </label>
                {uploadError && <p className="text-sm text-red-600">{uploadError}</p>}
                {images.length > 0 && (
                  <p className="text-xs text-gray-500">
                    The first image is what product cards show. Uploads save immediately; reordering
                    and removals apply when you save.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-gray-500">
                Save the product first, then upload images from Edit.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ptryon">Try-On PNG URL (Phase 3)</Label>
            <Input
              id="ptryon"
              value={tryOnUrl}
              onChange={(e) => setTryOnUrl(e.target.value)}
              placeholder="Transparent PNG for virtual try-on"
            />
          </div>
          <div className="space-y-2 border-t pt-3">
            <Label>Homepage placement</Label>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="pfeatured"
                  checked={isFeatured}
                  onCheckedChange={(v) => setIsFeatured(v)}
                />
                <Label htmlFor="pfeatured">Featured Products</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="ptrending"
                  checked={isTrending}
                  onCheckedChange={(v) => setIsTrending(v)}
                />
                <Label htmlFor="ptrending">Trending Now</Label>
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="psort" className="whitespace-nowrap">
                  Order
                </Label>
                <Input
                  id="psort"
                  type="number"
                  value={homepageSort}
                  onChange={(e) => setHomepageSort(e.target.value)}
                  placeholder="auto"
                  className="w-24"
                />
              </div>
            </div>
            <p className="text-xs text-gray-500">
              Lower numbers appear first; leave Order blank to let a product fall to the end. While
              no product is pinned to a section, that section keeps showing the newest products, so
              turning every switch off restores the previous behaviour rather than emptying the
              homepage.
            </p>
          </div>
          <div className="flex items-center justify-between border-t pt-2">
            <div className="flex items-center gap-2">
              <Switch id="pactive" checked={isActive} onCheckedChange={(v) => setIsActive(v)} />
              <Label htmlFor="pactive">Active (visible on site)</Label>
            </div>
            <div className="flex gap-3">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                className="bg-[#141776] hover:bg-[#0f1258]"
                disabled={uploading}
                onClick={() =>
                  onSave({
                    name,
                    sku,
                    category_id: categoryId,
                    brand: brand || null,
                    price_kes: parseFloat(priceKes) || 0,
                    frame_material: frameMaterial || null,
                    description: description || null,
                    images,
                    try_on_image_url: tryOnUrl || null,
                    is_active: isActive,
                    is_featured: isFeatured,
                    is_trending: isTrending,
                    homepage_sort:
                      homepageSort.trim() === '' ? null : Number.parseInt(homepageSort, 10),
                  })
                }
              >
                {isEdit ? 'Save Changes' : 'Add Product'}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Products() {
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('products.write');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('All');
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<DbCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [editProduct, setEditProduct] = useState<AdminProduct | undefined>();
  const [viewProduct, setViewProduct] = useState<AdminProduct | undefined>();
  /** Validation message from the API for create / update / deactivate. */
  const [formError, setFormError] = useState('');
  /**
   * Product pending deactivation confirmation. An in-app AlertDialog rather
   * than `window.confirm()` — a native confirm() silently returns `false`
   * with no dialog at all once a user has ever dismissed a prior one with
   * "Prevent this page from creating additional dialogs," which made
   * deactivating look like it did nothing.
   */
  const [deactivateTarget, setDeactivateTarget] = useState<AdminProduct | undefined>();
  const [deactivating, setDeactivating] = useState(false);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    Promise.all([fetchAllProducts(), api.catalog.listCategories()])
      .then(([prods, cats]) => {
        setProducts(prods);
        setCategories(cats);
      })
      .catch((e) => setLoadError(errorMessage(e, 'Could not load products')))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  /**
   * Map the dialog's form state onto the API's product DTO.
   *
   * Two things matter here. The API runs `forbidNonWhitelisted`, so any field
   * outside the DTO (`id`, `created_at`, the generated `search_tsv`) is a 400
   * rather than a silent strip — we therefore pick fields explicitly instead
   * of spreading. And the form uses `null` for "empty", while the DTO types
   * optionals as `string | undefined`, so nulls are normalised to undefined.
   *
   * `homepage_sort` is the exception: `null` there is a value, not "empty" —
   * it means "no pinned position", and is how staff take a product back off a
   * position it already holds. JSON drops `undefined`, so normalising it would
   * make the PATCH skip the field and leave the old position in place. Only an
   * `undefined` (field not in the form state at all) is omitted.
   */
  function toProductInput(data: Partial<AdminProduct>): UpdateProductInput {
    const orUndefined = (v: string | null | undefined) => (v == null || v === '' ? undefined : v);
    return {
      name: orUndefined(data.name),
      sku: orUndefined(data.sku),
      category_id: orUndefined(data.category_id),
      brand: orUndefined(data.brand),
      price_kes: data.price_kes ?? undefined,
      frame_material: orUndefined(data.frame_material),
      frame_shape: orUndefined(data.frame_shape),
      gender: orUndefined(data.gender),
      description: orUndefined(data.description),
      images: data.images ?? undefined,
      try_on_image_url: orUndefined(data.try_on_image_url),
      is_active: data.is_active ?? undefined,
      is_featured: data.is_featured ?? undefined,
      is_trending: data.is_trending ?? undefined,
      homepage_sort: data.homepage_sort,
    };
  }

  async function refreshProducts() {
    setProducts(await fetchAllProducts());
  }

  async function handleAddProduct(data: Partial<AdminProduct>) {
    const slug =
      (data.name ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') +
      '-' +
      Date.now();
    try {
      const input = toProductInput(data);
      if (!input.name || !input.sku || !input.category_id) {
        setFormError('Name, SKU and category are required.');
        return;
      }
      await api.admin.products.create({
        ...input,
        name: input.name,
        sku: input.sku,
        category_id: input.category_id,
        price_kes: input.price_kes ?? 0,
        slug,
      });
      setAddOpen(false);
      setFormError('');
      await refreshProducts();
    } catch (err) {
      setFormError((err as Error)?.message ?? 'Could not create the product.');
    }
  }

  async function handleEditProduct(data: Partial<AdminProduct>) {
    if (!editProduct) return;
    try {
      await api.admin.products.update(editProduct.id, toProductInput(data));
      setEditProduct(undefined);
      setFormError('');
      await refreshProducts();
    } catch (err) {
      setFormError((err as Error)?.message ?? 'Could not save the product.');
    }
  }

  /**
   * Undo for the deactivate above. Without it a mis-click was one-way from
   * the grid, even though the row was still sitting there marked Inactive.
   */
  async function handleReactivateProduct(id: string) {
    try {
      await api.admin.products.update(id, { is_active: true });
      setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: true } : p)));
      setFormError('');
    } catch (err) {
      setFormError((err as Error)?.message ?? 'Could not reactivate the product.');
    }
  }

  async function handleDeleteProduct() {
    if (!deactivateTarget) return;
    const id = deactivateTarget.id;
    setDeactivating(true);
    try {
      await api.admin.products.remove(id);
      setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: false } : p)));
      setFormError('');
      setDeactivateTarget(undefined);
    } catch (err) {
      setFormError((err as Error)?.message ?? 'Could not deactivate the product.');
      setDeactivateTarget(undefined);
    } finally {
      setDeactivating(false);
    }
  }

  const categoryTabs: CategoryFilter[] = ['All', ...categories.map((c) => c.name)];

  const filtered = products.filter((p) => {
    const matchSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.brand ?? '').toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchSearch) return false;
    if (activeCategory === 'All') return true;
    const cat = categories.find((c) => c.name === activeCategory);
    return cat ? p.category_id === cat.id : true;
  });

  // `products.category_id` is nullable in the schema, so an uncategorised
  // product renders a dash rather than being treated as a lookup miss.
  function categoryName(categoryId: string | null) {
    if (!categoryId) return '—';
    return categories.find((c) => c.id === categoryId)?.name ?? '—';
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Products</h2>
          <p className="mt-1 text-gray-500">Manage your product catalog</p>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="mr-2 h-4 w-4" />
              Import CSV
            </Button>
            <Button onClick={() => setAddOpen(true)} className="bg-[#141776] hover:bg-[#0f1258]">
              <Plus className="mr-2 h-4 w-4" />
              Add Product
            </Button>
          </div>
        )}
      </div>

      <ProductImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => setReloadKey((k) => k + 1)}
      />

      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />

      <ProductFormDialog
        open={addOpen}
        onOpenChange={(v) => {
          setAddOpen(v);
          if (!v) setFormError('');
        }}
        categories={categories}
        onSave={handleAddProduct}
      />
      <ProductFormDialog
        open={!!editProduct}
        onOpenChange={(v) => {
          if (!v) {
            setEditProduct(undefined);
            setFormError('');
          }
        }}
        product={editProduct}
        categories={categories}
        onSave={handleEditProduct}
        onImageUploaded={refreshProducts}
      />

      <ProductViewDialog
        product={viewProduct}
        categoryName={categoryName}
        onOpenChange={(v) => {
          if (!v) setViewProduct(undefined);
        }}
        onEdit={canWrite ? setEditProduct : undefined}
      />

      <AlertDialog
        open={!!deactivateTarget}
        onOpenChange={(v) => {
          if (!v && !deactivating) setDeactivateTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {deactivateTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It will be hidden from the storefront. You can restore it later from this list.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deactivating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deactivating}
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteProduct();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {deactivating ? 'Deactivating…' : 'Deactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {formError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
      )}

      {/*
        Category filter tabs: one fixed-height, horizontally scrollable row.
        They used to wrap, so when the categories arrived (only "All" before)
        the row grew to two lines and pushed the product card down (CLS).
      */}
      <div className="flex h-9 flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden">
        {categoryTabs.map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={`shrink-0 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              activeCategory === cat
                ? 'bg-[#141776] text-white'
                : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Product List</CardTitle>
              <CardDescription>{filtered.length} products</CardDescription>
            </div>
            <div className="relative w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                placeholder="Search by name, SKU, brand..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Product</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">SKU</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    Category
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Brand</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    Price (KES)
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Status</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Actions</th>
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton cols={7} />
              ) : (
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-sm text-gray-400">
                        No products found.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((product) => (
                      <tr key={product.id} className="border-b hover:bg-gray-50">
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            {productImage(product) ? (
                              <img
                                src={productImage(product)}
                                alt={product.name}
                                className="h-10 w-10 rounded-lg object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">
                                IMG
                              </div>
                            )}
                            <div className="flex flex-col items-start gap-1">
                              <span className="text-sm font-medium">{product.name}</span>
                              <TryOnBadge url={product.try_on_image_url} />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono text-sm text-gray-500">{product.sku}</td>
                        <td className="px-3 py-3 text-sm">{categoryName(product.category_id)}</td>
                        <td className="px-3 py-3 text-sm text-gray-600">{product.brand ?? '—'}</td>
                        <td className="px-3 py-3 text-sm font-medium">
                          {Number(product.price_kes).toLocaleString()}
                        </td>
                        <td className="px-3 py-3">
                          <StockBadge isActive={product.is_active} />
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="View product"
                              onClick={() => setViewProduct(product)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {canWrite && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title="Edit product"
                                aria-label={`Edit ${product.name}`}
                                onClick={() => setEditProduct(product)}
                              >
                                <Edit className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            {/* Soft delete: the API deactivates rather than
                                removing, because orders reference products.
                                The row stays put with an Inactive badge, so
                                without this affordance the click looked like
                                it had done nothing. */}
                            {!canWrite ? null : product.is_active ? (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-red-500 hover:text-red-700"
                                title="Deactivate (hides it from the storefront)"
                                onClick={() => setDeactivateTarget(product)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs text-green-600 hover:text-green-700"
                                title="Reactivate (shows it in the storefront again)"
                                onClick={() => handleReactivateProduct(product.id)}
                              >
                                Restore
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              )}
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
