import { renderMarkdown } from '@optex/validators';

/**
 * Renders staff-edited Markdown (content_blocks) in the policy-page style.
 *
 * `renderMarkdown` HTML-escapes the whole input before it adds its own fixed
 * set of tags and only writes vetted http(s)/mailto/tel/relative hrefs, so the
 * output is safe to inject.
 */
export default function MarkdownBlock({ markdown, className = '' }) {
  const html = renderMarkdown(markdown);
  if (!html) return null;
  return (
    <div
      className={`policy-markdown [&_a]:text-brand-blue [&_h2]:text-brand-blue [&_h3]:text-brand-dark space-y-3 [&_a]:font-semibold [&_a]:underline [&_h2:first-child]:mt-0 [&_h2]:mb-4 [&_h2]:mt-10 [&_h2]:text-[22px] [&_h2]:font-black [&_h3]:mt-6 [&_h3]:text-[18px] [&_h3]:font-bold [&_h4]:font-bold [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ul]:list-disc [&_ul]:space-y-2 ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
