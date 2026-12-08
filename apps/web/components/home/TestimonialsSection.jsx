import { publicApi, readForStaticPage } from '@/lib/api-server';
import Testimonials from './Testimonials';

/**
 * Server half of the home page testimonials (SPEC-12 D): reads the active
 * ones from the API and renders the section only when at least one exists.
 * Rendered on the server, so the section is in the first paint and never
 * pushes content down after load.
 */
export default async function TestimonialsSection() {
  const testimonials = await readForStaticPage(
    'home:Testimonials',
    () => publicApi({ revalidate: 300, tags: ['testimonials'] }).engagement.testimonials(),
    [],
  );
  if (!Array.isArray(testimonials) || testimonials.length === 0) return null;
  return <Testimonials testimonials={testimonials} />;
}
