import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAX_SMS_LENGTH,
  TEMPLATE_DEFINITIONS,
  templateDefinition,
  templatePairs,
} from '../../src/modules/notifications/templates/template-registry';
import {
  escapeHtml,
  extractVariables,
  htmlToText,
  renderTemplate,
  validateTemplate,
} from '../../src/modules/notifications/templates/template-render';
import {
  NotificationTemplatesService,
  TEMPLATE_CACHE_MS,
  smsSegments,
} from '../../src/modules/notifications/templates/notification-templates.service';
import { BROADCAST_LINK_PATTERN } from '../../src/modules/messaging/dto/messaging.dto';

/** SPEC-12 E: notification templates — rendering, validation, seed, fallback. */

const MIGRATIONS = join(__dirname, '../../../../Backend/supabase/migrations');
const MIGRATION = join(MIGRATIONS, '0104_notification_templates.sql');

/**
 * Later migrations that change an untouched seed text (for example 0109, the
 * eye test is paid at the branch), applied in order on top of the 0104 seed.
 */
function laterTextUpdates(): { key: string; channel: string; body: string }[] {
  const updates: { key: string; channel: string; body: string }[] = [];
  for (const file of readdirSync(MIGRATIONS).sort()) {
    if (file <= '0104' || !file.endsWith('.sql')) continue;
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    const pattern =
      /update public\.notification_templates\s+set body = \$t\$([\s\S]*?)\$t\$[\s\S]*?where key = '([a-z_.]+)'\s+and channel = '(sms|email|push)'/g;
    for (const m of sql.matchAll(pattern)) {
      updates.push({ key: m[2], channel: m[3], body: m[1] });
    }
  }
  return updates;
}

describe('template rendering', () => {
  it('substitutes {{name}} and tolerates inner spaces', () => {
    expect(
      renderTemplate('Hi {{name}}, order {{ order_number }}.', { name: 'Ann', order_number: 'X1' }),
    ).toBe('Hi Ann, order X1.');
  });

  it('renders a missing value as empty, never a literal placeholder', () => {
    expect(renderTemplate('A{{gone}}B', {})).toBe('AB');
    expect(renderTemplate('A{{n}}B', { n: null })).toBe('AB');
    expect(renderTemplate('{{n}}', { n: 0 })).toBe('0');
  });

  it('escapes HTML for email, except pre-escaped raw variables', () => {
    const out = renderTemplate(
      '<p>{{name}}</p><table>{{rows}}</table>',
      { name: '<script>alert("x")</script> & co', rows: '<tr><td>a</td></tr>' },
      { html: true, rawHtml: new Set(['rows']) },
    );
    expect(out).toBe(
      '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co</p><table><tr><td>a</td></tr></table>',
    );
  });

  it('does not escape plain-text channels', () => {
    expect(renderTemplate('{{x}}', { x: "<b>Tom's</b>" })).toBe("<b>Tom's</b>");
  });

  it('escapeHtml covers the five significant characters', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('extracts each variable once, in order', () => {
    expect(extractVariables('{{a}} {{b}} {{ a }} {{c_1}}')).toEqual(['a', 'b', 'c_1']);
    expect(extractVariables(null)).toEqual([]);
  });

  it('derives a readable text part from HTML', () => {
    expect(
      htmlToText(
        '<h2>Paid</h2><p>Order 1 • KES 5</p><p>Method: M-Pesa<br/>Ref: <strong>A&amp;B</strong></p>',
      ),
    ).toBe('Paid\nOrder 1 • KES 5\nMethod: M-Pesa\nRef: A&B');
  });
});

describe('template validation', () => {
  const sms = templateDefinition('order.confirmation')!;
  const push = templateDefinition('appointment.status.confirmed')!;

  it('accepts every built-in template', () => {
    for (const def of TEMPLATE_DEFINITIONS) {
      for (const [channel, t] of Object.entries(def.channels)) {
        expect({
          key: def.key,
          channel,
          problems: validateTemplate(def, channel as 'sms', t!.subject, t!.body),
        }).toEqual({ key: def.key, channel, problems: [] });
      }
    }
  });

  it('refuses a variable not in the key’s allowed list', () => {
    const problems = validateTemplate(sms, 'sms', null, 'Hi {{customer_name}} {{order_number}}');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ code: 'unknown_variable', variables: ['customer_name'] });
    expect(problems[0].message).toContain('{{order_number}}');
  });

  it('checks the subject too', () => {
    const problems = validateTemplate(push, 'push', 'Hi {{name}}', 'Body');
    expect(problems).toEqual([
      expect.objectContaining({ field: 'subject', code: 'unknown_variable' }),
    ]);
  });

  it('refuses an SMS over 459 characters once rendered with sample data', () => {
    const fits = 'x'.repeat(MAX_SMS_LENGTH);
    expect(validateTemplate(sms, 'sms', null, fits)).toEqual([]);
    const over = validateTemplate(sms, 'sms', null, fits + 'y');
    expect(over).toEqual([expect.objectContaining({ code: 'too_long' })]);
    // Placeholders count at their sample length, not their written length.
    const withVar = 'x'.repeat(MAX_SMS_LENGTH - 5) + '{{order_number}}';
    expect(validateTemplate(sms, 'sms', null, withVar)).toEqual([
      expect.objectContaining({ code: 'too_long' }),
    ]);
  });

  it('requires a body, and a subject/title outside SMS', () => {
    expect(validateTemplate(push, 'push', '', ' ')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'body', code: 'required' }),
        expect.objectContaining({ field: 'subject', code: 'required' }),
      ]),
    );
  });

  it('counts SMS segments the GSM-7 way', () => {
    expect(smsSegments(0)).toBe(0);
    expect(smsSegments(160)).toBe(1);
    expect(smsSegments(161)).toBe(2);
    expect(smsSegments(459)).toBe(3);
    expect(smsSegments(460)).toBe(4);
  });
});

describe('migration 0104 seed', () => {
  const sql = readFileSync(MIGRATION, 'utf8');
  const rows = [
    ...sql.matchAll(
      /\('([a-z_.]+)', '(sms|email|push)', (null|\$t\$([\s\S]*?)\$t\$), \$t\$([\s\S]*?)\$t\$\)/g,
    ),
  ].map((m) => ({ key: m[1], channel: m[2], subject: m[3] === 'null' ? null : m[4], body: m[5] }));
  for (const u of laterTextUpdates()) {
    const row = rows.find((r) => r.key === u.key && r.channel === u.channel);
    if (row) row.body = u.body;
  }

  it('seeds exactly the built-in text (with later text updates), one row per (key, channel)', () => {
    const expected = templatePairs().map(({ key, channel }) => {
      const t = templateDefinition(key)!.channels[channel]!;
      return { key, channel, subject: t.subject, body: t.body };
    });
    expect(rows).toEqual(expected);
  });
});

describe('NotificationTemplatesService', () => {
  function harness(result: () => { data: unknown; error: unknown }) {
    const select = jest.fn(async () => result());
    const supabase = { client: { from: jest.fn(() => ({ select })) } };
    const service = new NotificationTemplatesService(supabase as never, {} as never);
    return { service, select };
  }

  it('uses the stored text when there is a row', async () => {
    const { service } = harness(() => ({
      data: [
        {
          key: 'order.status.dispatched',
          channel: 'sms',
          subject: null,
          body: 'Shipped {{order_number}}!',
          updated_at: '',
          updated_by: null,
        },
      ],
      error: null,
    }));
    await expect(
      service.render('order.status.dispatched', 'sms', { order_number: 'A1' }),
    ).resolves.toEqual({ subject: null, body: 'Shipped A1!', text: null });
  });

  it('falls back to the built-in text when the row is missing', async () => {
    const { service } = harness(() => ({ data: [], error: null }));
    const msg = await service.render('order.status.dispatched', 'push', { order_number: 'A1' });
    expect(msg).toEqual({
      subject: 'Order A1 has been dispatched',
      body: 'Order A1 is on its way to you.',
      text: null,
    });
  });

  it('falls back to the built-in text when the database cannot be read', async () => {
    const { service } = harness(() => ({ data: null, error: { message: 'fetch failed' } }));
    const msg = await service.render('payment.received', 'sms', {
      order_number: 'A1',
      total: '10.00',
      provider: 'M-Pesa',
      reference: 'R',
    });
    expect(msg.body).toBe(
      'Optex: payment received for Order A1 • KES 10.00 via M-Pesa. Ref R. Your order is being processed. Asante!',
    );
  });

  it('renders email as escaped HTML with a text part', async () => {
    const { service } = harness(() => ({ data: [], error: null }));
    const msg = await service.render('order.cancellation.declined', 'email', {
      order_number: 'A1',
      reason: ' <b>No</b>',
    });
    expect(msg.subject).toBe('About your cancellation request — A1');
    expect(msg.body).toContain('&lt;b&gt;No&lt;/b&gt;');
    expect(msg.text).toBe(
      'We could not cancel order A1. <b>No</b> Please call your branch if you would like to discuss it.',
    );
  });

  it('reads the table at most once per cache window', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    try {
      const { service, select } = harness(() => ({ data: [], error: null }));
      await service.render('order.placed', 'push', {});
      await service.render('order.placed', 'push', {});
      expect(select).toHaveBeenCalledTimes(1);
      jest.setSystemTime(1_000_000 + TEMPLATE_CACHE_MS + 1);
      await service.render('order.placed', 'push', {});
      expect(select).toHaveBeenCalledTimes(2);
      service.invalidate();
      await service.render('order.placed', 'push', {});
      expect(select).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('preview renders sample data and reports problems without throwing', () => {
    const { service } = harness(() => ({ data: [], error: null }));
    const p = service.preview(
      'order.status.dispatched',
      'sms',
      null,
      'Hi {{nope}} {{order_number}}',
    );
    expect(p.body).toBe('Hi  OPX-20261209-0042');
    expect(p.segments).toBe(1);
    expect(p.problems).toEqual([expect.objectContaining({ code: 'unknown_variable' })]);
  });
});

describe('broadcast link', () => {
  it.each(['/offers', '/products/classic-aviator', '/shop?category=sun', '/'])(
    'accepts %s',
    (l) => {
      expect(BROADCAST_LINK_PATTERN.test(l)).toBe(true);
    },
  );
  it.each(['https://evil.example', '//evil.example', 'offers', '/a b', 'javascript:alert(1)'])(
    'rejects %s',
    (l) => {
      expect(BROADCAST_LINK_PATTERN.test(l)).toBe(false);
    },
  );
});
