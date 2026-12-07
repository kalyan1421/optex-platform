import {
  markdownToPlainText,
  parseFaqMarkdown,
  renderMarkdown,
} from '../../../../packages/validators/src/markdown';

/**
 * Wave 4 (content_blocks, 0088): staff-edited policy text is rendered with a
 * small renderer that escapes everything first. These tests pin the safety
 * guarantees as much as the formatting.
 */
describe('renderMarkdown', () => {
  it('renders headings one level down, paragraphs, lists and inline formatting', () => {
    const html = renderMarkdown(
      '# Returns\n\nWe **repair** or *replace*.\nSecond line.\n\n- one\n- two `x`\n\n1. first\n2. second',
    );
    expect(html).toBe(
      [
        '<h2>Returns</h2>',
        '<p>We <strong>repair</strong> or <em>replace</em>.\nSecond line.</p>',
        '<ul><li>one</li><li>two <code>x</code></li></ul>',
        '<ol><li>first</li><li>second</li></ol>',
      ].join('\n'),
    );
  });

  it('escapes raw HTML instead of emitting it', () => {
    const html = renderMarkdown('<script>alert(1)</script> <img src=x onerror="alert(1)">');
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&quot;alert(1)&quot;');
  });

  it('keeps safe links and drops unsafe ones to plain text', () => {
    expect(renderMarkdown('[Warranty](/warranty)')).toBe('<p><a href="/warranty">Warranty</a></p>');
    expect(renderMarkdown('[Site](https://example.com/a_b_c)')).toBe(
      '<p><a href="https://example.com/a_b_c" rel="noopener noreferrer nofollow" target="_blank">Site</a></p>',
    );
    expect(renderMarkdown('[Mail](mailto:info@example.com)')).toContain('href="mailto:');
    expect(renderMarkdown('[x](javascript:alert(1))')).not.toContain('<a');
    expect(renderMarkdown('[x](data:text/html,hi)')).not.toContain('<a');
    expect(renderMarkdown('[x](//evil.example)')).not.toContain('<a');
  });

  it('cannot break out of an href with quotes', () => {
    const html = renderMarkdown('[x](https://a.example/"onmouseover="alert(1))');
    expect(html).not.toMatch(/"\s*onmouseover=/);
  });

  it('ignores NUL placeholders smuggled into the input', () => {
    expect(renderMarkdown('a \u00000\u0000 b')).toBe('<p>a 0 b</p>');
  });

  it('returns empty string for blank input', () => {
    expect(renderMarkdown('   \n')).toBe('');
    expect(renderMarkdown(null)).toBe('');
  });
});

describe('parseFaqMarkdown', () => {
  it('splits ## Question headings into entries and drops empty ones', () => {
    expect(
      parseFaqMarkdown(
        'intro ignored\n## Do you open on Sundays?\nSome branches do.\n\n## Empty\n\n### Gift cards?\nNot yet.',
      ),
    ).toEqual([
      { question: 'Do you open on Sundays?', answer: 'Some branches do.' },
      { question: 'Gift cards?', answer: 'Not yet.' },
    ]);
  });
});

describe('markdownToPlainText', () => {
  it('strips markup for JSON-LD', () => {
    expect(markdownToPlainText('**Yes** — see [the policy](/returns).\n- a')).toBe(
      'Yes — see the policy. a',
    );
  });
});
