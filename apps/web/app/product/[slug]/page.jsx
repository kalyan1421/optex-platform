import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicApi } from '@/lib/api-server';
import { productParams } from '@/lib/catalogue-server';
import WhatsAppButton from '@/components/support/WhatsAppButton';
import { loadDeliverySettings } from '@/lib/delivery-server';
import { loadWhatsappNumber } from '@/lib/support-server';
import { kes } from '@/lib/money';
import { productWhatsappMessage } from '@/lib/whatsapp';
import { formatKesNumber } from '@optex/ui/lib/format';
import { getProductImageUrl } from '@/lib/product-image';
import ProductPurchasePanel from '@/components/product/ProductPurchasePanel';
import ProductTabs from '@/components/product/ProductTabs';
import ReviewForm from '@/components/product/ReviewForm';
import SimilarProducts from '@/components/product/SimilarProducts';
import ProductGallery from '@/components/product/ProductGallery';
import { serializeJsonLd } from '@/lib/json-ld';
import { absoluteUrl } from '@/lib/site-url';
import { hasTryOn, tryOnHref } from '@/lib/tryon';

/**
 * schema.org availability from the API's stock hint (`available_stock`, the sum
 * across branches). `null` means the inventory import has not happened for this
 * product — claim nothing rather than a stock level we do not know.
 */
function schemaAvailability(product) {
  if (!product.is_active) return 'https://schema.org/Discontinued';
  const stock = product.available_stock;
  if (typeof stock !== 'number') return undefined;
  return stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
}

/** Absolute image URL — JSON-LD consumers do not resolve relative paths. */
function absoluteImage(url) {
  return url.startsWith('http') ? url : absoluteUrl(url);
}

/**
 * /product/[slug] — Server Component (SPEC-03 R2, Sprint 5).
 *
 * Was a `'use client'` page that fetched the product from the browser after
 * mount and rendered its JSON-LD after hydration — invisible to crawlers and
 * to link-preview bots (WhatsApp, Facebook) that never run JavaScript. Now
 * the product, its reviews and related products are fetched on the server
 * and the response carries the full page — gallery, description, price,
 * structured data — in the initial HTML. `ProductPurchasePanel`, `ProductTabs`,
 * `ReviewForm` and `SimilarProducts` are the only parts that need a browser
 * (colour/quantity state, tab state, the review form, and cart mutations),
 * split out as small client islands.
 *
 * `publicApi` sends no cookies, so the response is cacheable and identical
 * for every visitor — the same trade `/shop` already made.
 */

async function loadProduct(slug) {
  const api = publicApi({ revalidate: 60, tags: ['catalogue', `product:${slug}`] });
  try {
    return await api.catalog.getProduct(slug);
  } catch (err) {
    if (err?.status === 404) return null;
    throw err;
  }
}

async function loadExtras(productId) {
  const api = publicApi({ revalidate: 60, tags: ['catalogue', `product:${productId}`] });
  const [related, reviewsData] = await Promise.all([
    api.catalog.getRelatedProducts(productId).catch((err) => {
      console.error('[product] related products fetch failed:', err);
      return [];
    }),
    api.reviews.listForProduct(productId).catch((err) => {
      console.error('[product] reviews fetch failed:', err);
      // Not the same as "no reviews yet": the page says which one it is.
      return { reviews: [], aggregate: { averageRating: null, count: 0 }, failed: true };
    }),
  ]);
  return { related, reviewsData };
}

/**
 * Every product in the catalogue, so hosts that build pages ahead of time have
 * them ready. A product added later is still rendered on its first visit.
 */
export async function generateStaticParams() {
  return productParams();
}

export async function generateMetadata(props) {
  const params = await props.params;
  const product = await loadProduct(params.slug);

  if (!product) {
    return { title: 'Product | Optex Opticians' };
  }

  const description =
    product.description ||
    `${product.name} — eyewear from ${product.brand || 'Optex Opticians'}. Shop online with delivery across Kenya.`;
  const image = getProductImageUrl(product);

  return {
    title: `${product.name} | Optex Opticians`,
    description,
    alternates: { canonical: `/product/${params.slug}` },
    openGraph: {
      title: product.name,
      description,
      url: `/product/${params.slug}`,
      type: 'website',
      images: [{ url: image, alt: product.name }],
    },
    twitter: { card: 'summary_large_image', title: product.name, description, images: [image] },
  };
}

function formatReviewDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-KE', {
      timeZone: 'Africa/Nairobi',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function StarDisplay({ rating, max = 5 }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[...Array(max)].map((_, i) => (
        <span
          key={i}
          style={{ color: i < rating ? '#E53935' : '#d1d5db', fontSize: '1.1rem', lineHeight: 1 }}
        >
          {i < rating ? '★' : '☆'}
        </span>
      ))}
    </span>
  );
}

export default async function Page(props) {
  const params = await props.params;
  const product = await loadProduct(params.slug);
  if (!product) {
    notFound();
  }

  const [{ related, reviewsData }, whatsappNumber, delivery] = await Promise.all([
    loadExtras(product.id),
    loadWhatsappNumber(),
    loadDeliverySettings(),
  ]);
  const similar = related.slice(0, 3);
  const { reviews, aggregate, failed: reviewsFailed } = reviewsData;
  const mainImage = getProductImageUrl(product);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: product.name,
        description: product.description || product.name,
        brand: { '@type': 'Brand', name: product.brand || 'Optex' },
        sku: product.sku,
        image: absoluteImage(mainImage),
        url: absoluteUrl(`/product/${params.slug}`),
        ...(aggregate.count > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: aggregate.averageRating,
                reviewCount: aggregate.count,
              },
            }
          : {}),
        offers: {
          '@type': 'Offer',
          price: product.price_kes,
          priceCurrency: 'KES',
          url: absoluteUrl(`/product/${params.slug}`),
          ...(schemaAvailability(product) ? { availability: schemaAvailability(product) } : {}),
          seller: { '@type': 'Organization', name: 'Optex Opticians' },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: absoluteUrl('/') },
          { '@type': 'ListItem', position: 2, name: 'Shop', item: absoluteUrl('/shop') },
          {
            '@type': 'ListItem',
            position: 3,
            name: product.name,
            item: absoluteUrl(`/product/${params.slug}`),
          },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-[100px] pt-[38px]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      {/* SPEC-12 D: WhatsApp with the product name prefilled (hidden when unset). */}
      <WhatsAppButton number={whatsappNumber} message={productWhatsappMessage(product.name)} />
      <div className="mx-auto flex w-full max-w-[1440px] flex-col px-6 lg:px-[100px]">
        {/* Breadcrumb. On a phone the product name is the heading a few
            pixels below, so the trail stops at Shop (phone audit R12). */}
        <nav
          aria-label="Breadcrumb"
          className="mx-auto mb-6 flex w-full max-w-[1240px] items-center gap-[8px] sm:mb-[38px]"
        >
          <Link
            href="/"
            className="hover:text-brand-blue text-[#717182]"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              lineHeight: '21px',
              fontWeight: 400,
            }}
          >
            Home
          </Link>
          <span
            className="text-[#717182]"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              lineHeight: '21px',
              fontWeight: 400,
            }}
          >
            /
          </span>
          <Link
            href="/shop"
            className="hover:text-brand-blue text-[#717182]"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              lineHeight: '21px',
              fontWeight: 400,
            }}
          >
            Shop
          </Link>
          <span
            aria-hidden="true"
            className="hidden text-[#717182] sm:inline"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              lineHeight: '21px',
              fontWeight: 400,
            }}
          >
            /
          </span>
          <span
            aria-current="page"
            className="hidden min-w-0 truncate text-[#000000] sm:inline"
            style={{
              fontFamily: 'var(--font-montserrat), sans-serif',
              fontSize: '14px',
              lineHeight: '21px',
              fontWeight: 400,
            }}
          >
            {product.name}
          </span>
        </nav>

        {/* Product Section */}
        <div className="mx-auto mb-[60px] flex w-full max-w-[1240px] flex-col gap-[60px] lg:flex-row">
          {/* Image Gallery */}
          <ProductGallery product={product} />

          {/* Product Info */}
          <div className="flex flex-col lg:w-[590px]">
            <p
              className="mb-[29px] uppercase text-[#E53935]"
              style={{
                fontFamily: 'var(--font-montserrat), sans-serif',
                fontSize: '14px',
                lineHeight: '21px',
                fontWeight: 400,
                letterSpacing: '2px',
              }}
            >
              {product.brand || '—'}
            </p>
            <h1
              className="-mt-[29px] mb-[16px] pt-[29px] text-[#000000]"
              style={{
                fontFamily: 'var(--font-poppins), sans-serif',
                fontSize: 'clamp(28px, 6vw, 48px)',
                lineHeight: 1.25,
                fontWeight: 700,
              }}
            >
              {product.name}
            </h1>

            <div className="mb-[29px] flex items-center gap-[16px]">
              {aggregate.count > 0 ? (
                <>
                  <div className="flex items-center text-[#FFC107]">
                    {[...Array(5)].map((_, i) => (
                      <svg
                        key={i}
                        className="h-[18px] w-[18px]"
                        fill={i < Math.round(aggregate.averageRating) ? 'currentColor' : '#d1d5db'}
                        viewBox="0 0 20 20"
                      >
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    ))}
                  </div>
                  <span
                    className="text-[#717182]"
                    style={{
                      fontFamily: 'var(--font-montserrat), sans-serif',
                      fontSize: '14px',
                      lineHeight: '21px',
                      fontWeight: 400,
                    }}
                  >
                    ({aggregate.count} Customer {aggregate.count === 1 ? 'Review' : 'Reviews'})
                  </span>
                </>
              ) : (
                <span
                  className="text-[#717182]"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '14px',
                    lineHeight: '21px',
                    fontWeight: 400,
                  }}
                >
                  {reviewsFailed ? 'Reviews are not available right now' : 'No reviews yet'}
                </span>
              )}
            </div>

            <div className="mb-[32px]">
              <span
                className="text-brand-blue"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontSize: '32px',
                  lineHeight: '48px',
                  fontWeight: 700,
                }}
              >
                KES {formatKesNumber(product.price_kes)}
              </span>
            </div>

            {/* No fallback copy: the old one described Executive Pro, and
                showed on every product that had no description. */}
            {product.description && (
              <p
                className="mb-[32px] text-[#4A4A4A]"
                style={{
                  fontFamily: 'var(--font-montserrat), sans-serif',
                  fontSize: '16px',
                  lineHeight: '26px',
                  fontWeight: 400,
                }}
              >
                {product.description}
              </p>
            )}

            {hasTryOn(product) && (
              // A plain <a>, not <Link>: the camera permission policy belongs to
              // the document, and only a full load of /try-on gets camera=(self).
              <a
                href={tryOnHref(product.slug)}
                className="border-brand-blue text-brand-blue hover:bg-brand-blue mb-[24px] inline-flex h-[48px] w-fit items-center gap-[10px] rounded-full border-[1.6px] bg-white px-[22px] text-[16px] font-semibold transition-colors hover:text-white"
                style={{ fontFamily: 'var(--font-montserrat), sans-serif' }}
                aria-label={`Try on ${product.name} with your camera`}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="6.5" cy="13" r="3.5" />
                  <circle cx="17.5" cy="13" r="3.5" />
                  <path d="M10 13h4M3 13V9l2-3M21 13V9l-2-3" />
                </svg>
                Try on
              </a>
            )}

            <ProductPurchasePanel product={product} mainImage={mainImage} />

            {/* Info Badges */}
            <div className="flex min-h-[56.8px] flex-wrap items-center gap-x-[24px] gap-y-[12px] border-t-[0.8px] border-[#D4D4D4] pt-[20px]">
              <div className="flex items-center gap-[12px]">
                <div className="relative flex h-[24px] w-[24px] items-center justify-center">
                  <svg
                    width="18"
                    height="22"
                    viewBox="0 0 18 22"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="absolute left-[3px] top-[1px]"
                  >
                    <path
                      d="M17 12.0004C17 17.0004 13.5 19.5005 9.34 20.9505C9.12216 21.0243 8.88554 21.0207 8.67 20.9405C4.5 19.5005 1 17.0004 1 12.0004V5.00045C1 4.73523 1.10536 4.48088 1.29289 4.29334C1.48043 4.10581 1.73478 4.00045 2 4.00045C4 4.00045 6.5 2.80045 8.24 1.28045C8.45185 1.09945 8.72135 1 9 1C9.27865 1 9.54815 1.09945 9.76 1.28045C11.51 2.81045 14 4.00045 16 4.00045C16.2652 4.00045 16.5196 4.10581 16.7071 4.29334C16.8946 4.48088 17 4.73523 17 5.00045V12.0004Z"
                      stroke="#2E3192"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <svg
                    width="8"
                    height="6"
                    viewBox="0 0 8 6"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="absolute left-[8px] top-[9px]"
                  >
                    <path
                      d="M1 3L3 5L7 1"
                      stroke="#2E3192"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <Link
                  href="/warranty"
                  className="hover:text-brand-blue text-[#4A4A4A] underline underline-offset-2"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '14px',
                    lineHeight: '21px',
                    fontWeight: 400,
                  }}
                >
                  Warranty details
                </Link>
              </div>
              <div className="flex items-center gap-[12px]">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="flex-shrink-0"
                >
                  <path
                    d="M14 18V6C14 5.46957 13.7893 4.96086 13.4142 4.58579C13.0391 4.21071 12.5304 4 12 4H4C3.46957 4 2.96086 4.21071 2.58579 4.58579C2.21071 4.96086 2 5.46957 2 6V17C2 17.2652 2.10536 17.5196 2.29289 17.7071C2.48043 17.8946 2.73478 18 3 18H5"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M15 18H9"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M19 18H21C21.2652 18 21.5196 17.8946 21.7071 17.7071C21.8946 17.5196 22 17.2652 22 17V13.35C21.9996 13.1231 21.922 12.903 21.78 12.726L18.3 8.376C18.2065 8.25888 18.0878 8.16428 17.9528 8.0992C17.8178 8.03412 17.6699 8.00021 17.52 8H14"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M17 20C18.1046 20 19 19.1046 19 18C19 16.8954 18.1046 16 17 16C15.8954 16 15 16.8954 15 18C15 19.1046 15.8954 20 17 20Z"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M7 20C8.10457 20 9 19.1046 9 18C9 16.8954 8.10457 16 7 16C5.89543 16 5 16.8954 5 18C5 19.1046 5.89543 20 7 20Z"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span
                  className="text-[#4A4A4A]"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '14px',
                    lineHeight: '21px',
                    fontWeight: 400,
                  }}
                >
                  {delivery.flatFeeKes > 0
                    ? `Delivery ${kes(delivery.flatFeeKes)}`
                    : 'Free delivery'}
                  {delivery.pickupInStore ? ' · free branch pickup' : ''}
                </span>
              </div>
              <div className="flex items-center gap-[12px]">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="flex-shrink-0"
                >
                  <path
                    d="M3 12C3 9.61305 3.94821 7.32387 5.63604 5.63604C7.32387 3.94821 9.61305 3 12 3C14.516 3.00947 16.931 3.99122 18.74 5.74L21 8"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M21 3V8H16"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M21 12C21 14.3869 20.0518 16.6761 18.364 18.364C16.6761 20.0518 14.3869 21 12 21C9.48395 20.9905 7.06897 20.0088 5.26 18.26L3 16"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 16H3V21"
                    stroke="#2E3192"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <Link
                  href="/returns"
                  className="hover:text-brand-blue text-[#4A4A4A] underline underline-offset-2"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '14px',
                    lineHeight: '21px',
                    fontWeight: 400,
                  }}
                >
                  Returns policy
                </Link>
              </div>
            </div>
          </div>
        </div>

        <ProductTabs product={product} delivery={delivery} />

        {/* Customer Reviews */}
        <section className="mx-auto mt-[12px] w-full max-w-[1240px] border-t-[0.8px] border-[#D4D4D4] pt-[40px]">
          <div className="mb-6 sm:mb-10">
            <p className="text-danger mb-2 text-[12px] font-bold uppercase tracking-[0.2em]">
              FEEDBACK
            </p>
            <h2 className="text-[24px] font-black text-gray-900 sm:text-[32px]">
              Customer Reviews
            </h2>
          </div>

          {reviews.length === 0 ? (
            // One line, not a large grey box: on a phone the empty box took a
            // whole screen before the review form (phone audit R13).
            <p className="mb-8 text-[15px] text-gray-600">
              {reviewsFailed ? 'We could not load the reviews right now.' : 'No reviews yet.'}{' '}
              <a href="#write-review" className="text-brand-blue font-semibold underline">
                Write a review
              </a>
            </p>
          ) : (
            <div className="mb-12 space-y-4">
              {reviews.map((review) => (
                <div
                  key={review.id}
                  className="rounded-[20px] border border-[#e5e7eb] bg-white px-6 py-5 shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="bg-brand-blue flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-bold text-white">
                        C
                      </div>
                      <div>
                        <p className="flex flex-wrap items-center gap-2 text-[14px] font-bold leading-tight text-gray-900">
                          Customer
                          {/* F-12: reviews carry `verified_purchase`, set once by
                              trigger when the author had actually ordered the
                              product. Showing it is the whole point of collecting
                              it — an unbadged review is not hidden or ranked
                              down, the reader is just told which is which. */}
                          {review.verified_purchase ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wide text-green-700">
                              <svg
                                className="h-3 w-3"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M5 13l4 4L19 7"
                                />
                              </svg>
                              Verified purchase
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[12px] font-medium text-gray-400">
                          {formatReviewDate(review.created_at)}
                        </p>
                      </div>
                    </div>
                    <StarDisplay rating={review.rating} />
                  </div>
                  <p className="text-[14px] leading-relaxed text-gray-600">{review.body}</p>
                  {/* `admin_reply` has been part of the API's review payload
                      since it shipped (the admin panel's Reviews page can set
                      one on any review), but nothing on the storefront ever
                      rendered it — a customer's review could be replied to
                      and the reply would exist only in the database. */}
                  {review.admin_reply && (
                    <div className="border-brand-blue mt-3 rounded-[14px] border-l-[3px] bg-[#f8f9fa] px-4 py-3">
                      <p className="text-brand-blue mb-1 text-[12px] font-bold uppercase tracking-wide">
                        Response from Optex Opticians
                      </p>
                      <p className="text-[13px] leading-relaxed text-gray-600">
                        {review.admin_reply}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <ReviewForm productId={product.id} />
        </section>

        {/* Similar Products */}
        {similar.length > 0 && (
          <div className="mx-auto mt-[60px] w-full max-w-[1240px]">
            <div className="mb-[24px] flex w-full flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-0 lg:h-[89px]">
              <div className="flex w-full min-w-0 flex-col gap-[8px] sm:w-[339.56px]">
                <p
                  className="uppercase text-[#E53935]"
                  style={{
                    fontFamily: 'var(--font-montserrat), sans-serif',
                    fontSize: '14px',
                    lineHeight: '21px',
                    fontWeight: 400,
                    letterSpacing: '2px',
                  }}
                >
                  RECOMMENDATION
                </p>
                <h2
                  className="text-[#000000]"
                  style={{
                    fontFamily: 'var(--font-poppins), sans-serif',
                    fontSize: 'clamp(26px, 5vw, 40px)',
                    lineHeight: 1.5,
                    fontWeight: 700,
                  }}
                >
                  Similar Products
                </h2>
              </div>
              <Link
                href="/shop"
                className="text-brand-blue mb-[12px] flex items-center gap-[7px]"
                style={{
                  fontFamily: 'var(--font-poppins), sans-serif',
                  fontSize: '16px',
                  lineHeight: '24px',
                  fontWeight: 600,
                }}
              >
                View All
                <svg
                  className="h-[11.67px] w-[11.67px]"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  strokeWidth="1.67"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>

            <SimilarProducts products={similar} />
          </div>
        )}
      </div>
    </div>
  );
}
