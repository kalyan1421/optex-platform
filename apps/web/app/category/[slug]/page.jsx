import { notFound } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { publicApi } from '@/lib/api-server';
import { categoryParams } from '@/lib/catalogue-server';
import ProductCard from '@/components/product/ProductCard';

/**
 * /category/[slug] — Server Component (SPEC-03 R2, Sprint 6).
 *
 * Was already server-rendered, but read directly from Supabase via
 * `createServerSupabase` — the one page in the storefront still doing that,
 * and the reason gap G-5 existed (no `GET /categories/:slug` endpoint to
 * swap to). That endpoint now exists; this reads through `publicApi()` like
 * every other converted page, so the whole storefront agrees on one data
 * path and one cache story.
 *
 * Also fixes a live bug found while making this change: `categories` has no
 * `description` column (confirmed directly against the schema — `column
 * "description" does not exist`), so the old `.select('id, name, slug,
 * description')` errored on every request and `data` came back `null`,
 * meaning this page 404'd unconditionally. Dropped here rather than added to
 * the schema, since nothing populates it and the page never needed it to
 * render — it only ever showed a computed fallback line.
 */

async function loadCategory(slug) {
  const api = publicApi({ revalidate: 60, tags: ['catalogue', `category:${slug}`] });
  try {
    return await api.catalog.getCategory(slug);
  } catch (err) {
    if (err?.status === 404) return null;
    throw err;
  }
}

/** Every category, built ahead of time where the host supports it. */
export async function generateStaticParams() {
  return categoryParams();
}

export async function generateMetadata(props) {
  const params = await props.params;
  const category = await loadCategory(params.slug);

  if (!category) {
    return { title: 'Category | Optex Opticians' };
  }

  return {
    title: `${category.name} | Optex Opticians`,
    description: `Shop our ${category.name} collection — premium eyewear at Optex Opticians Kenya.`,
    alternates: { canonical: `/category/${params.slug}` },
  };
}

export default async function CategoryPage(props) {
  const params = await props.params;
  const category = await loadCategory(params.slug);
  if (!category) {
    notFound();
  }

  const api = publicApi({ revalidate: 60, tags: ['catalogue', `category:${params.slug}`] });
  const { items: products } = await api.catalog.listProducts({ category: params.slug, limit: 60 });

  const categoryLabels = {
    eyeglasses: 'PRESCRIPTION',
    sunglasses: 'SUN PROTECTION',
    kids: "CHILDREN'S EYEWEAR",
    'contact-lenses': 'VISION CORRECTION',
    'computer-glasses': 'DIGITAL WELLNESS',
    'reading-glasses': 'NEAR VISION',
  };

  const categoryImages = {
    eyeglasses:
      'https://images.unsplash.com/photo-1574258495973-f010dfbb5371?q=80&w=2070&auto=format',
    sunglasses:
      'https://images.unsplash.com/photo-1511499767150-a48a237f0083?q=80&w=2070&auto=format',
    kids: 'https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?q=80&w=2070&auto=format',
    'contact-lenses':
      'https://images.unsplash.com/photo-1559757175-0eb30cd8c063?q=80&w=2070&auto=format',
    'computer-glasses':
      'https://images.unsplash.com/photo-1593642632559-0c6d3fc62b89?q=80&w=2070&auto=format',
    'reading-glasses':
      'https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?q=80&w=2070&auto=format',
  };

  const heroImage = categoryImages[params.slug] || categoryImages.eyeglasses;
  const categoryLabel = categoryLabels[params.slug] || 'EYEWEAR';

  return (
    <div className="min-h-screen bg-white">
      {/* Hero */}
      <section className="relative flex h-[220px] items-center justify-center overflow-hidden sm:h-[340px] lg:h-[380px]">
        <div className="absolute inset-0 z-0 scale-105">
          <Image src={heroImage} alt="" fill priority sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-[#1A1A2E]/75"></div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#1a1a1a]/60 to-transparent"></div>
        </div>
        <div className="relative z-10 mx-auto max-w-3xl px-4 text-center">
          <p className="mb-3 text-[12px] font-bold uppercase tracking-[0.25em] text-[#FF8A80]">
            {categoryLabel}
          </p>
          <h1 className="mb-2 text-[32px] font-black tracking-tight text-white drop-shadow-2xl sm:mb-4 sm:text-[48px]">
            {category.name}
          </h1>
          <p className="text-[14px] font-medium text-white/80">
            {products.length} product{products.length !== 1 ? 's' : ''} available
          </p>
        </div>
      </section>

      {/* Breadcrumb */}
      <div className="page-container">
        <div className="flex items-center border-b border-gray-100 py-5 text-[13px]">
          <Link href="/" className="hover:text-brand-blue text-gray-400 transition-colors">
            Home
          </Link>
          <span className="mx-2 text-gray-300">/</span>
          <Link href="/shop" className="hover:text-brand-blue text-gray-400 transition-colors">
            Shop
          </Link>
          <span className="mx-2 text-gray-300">/</span>
          <span className="font-bold text-gray-900">{category.name}</span>
        </div>
      </div>

      {/* Products Grid */}
      <div className="page-container py-10 sm:py-12">
        {/* Header row */}
        <div className="mb-6 flex justify-end sm:mb-8">
          {/* The hero already names the category and counts its products,
              and the breadcrumb ends on it; a third heading here only pushed
              the products down (phone audit R6). */}
          <Link
            href="/shop"
            className="text-brand-blue flex items-center gap-1 self-start text-[13px] font-bold hover:underline sm:self-auto"
          >
            View all products
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M17 8l4 4m0 0l-4 4m4-4H3"
              />
            </svg>
          </Link>
        </div>

        {products.length === 0 ? (
          <div className="rounded-[24px] bg-[#f8f9fa] py-20 text-center">
            <div className="mb-4 text-[40px]">👓</div>
            <p className="mb-2 text-[17px] font-bold text-gray-700">No products found</p>
            <p className="mb-6 text-[14px] text-gray-400">
              We&rsquo;re restocking this category. Check back soon!
            </p>
            <Link
              href="/shop"
              className="bg-brand-blue inline-flex items-center gap-2 rounded-full px-6 py-3 text-[14px] font-bold text-white transition-colors hover:bg-[#1e2361]"
            >
              Browse all products
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {products.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                priority={index < 2}
                sizes="(min-width: 1024px) 22vw, (min-width: 768px) 30vw, 46vw"
              />
            ))}
          </div>
        )}
      </div>

      {/* Related Categories */}
      <section className="mt-4 bg-[#f8f9fa] py-12">
        <div className="page-container">
          <h3 className="mb-6 text-[18px] font-black text-gray-900">Browse Other Categories</h3>
          <div className="flex flex-wrap gap-3">
            {[
              { slug: 'eyeglasses', name: 'Eyeglasses' },
              { slug: 'sunglasses', name: 'Sunglasses' },
              { slug: 'kids', name: 'Kids' },
              { slug: 'computer-glasses', name: 'Computer Glasses' },
              { slug: 'reading-glasses', name: 'Reading Glasses' },
            ]
              .filter((c) => c.slug !== params.slug)
              .map((cat) => (
                <Link
                  key={cat.slug}
                  href={`/category/${cat.slug}`}
                  className="hover:border-brand-blue hover:text-brand-blue rounded-full border border-gray-200 bg-white px-5 py-2.5 text-[13px] font-bold text-gray-700 transition-all hover:shadow-sm"
                >
                  {cat.name}
                </Link>
              ))}
          </div>
        </div>
      </section>
    </div>
  );
}
