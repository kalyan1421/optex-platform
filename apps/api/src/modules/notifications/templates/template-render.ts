/**
 * `{{variable}}` rendering and validation for notification templates
 * (SPEC-12 E). Pure — no I/O — so it is unit-tested directly.
 */

import {
  MAX_EMAIL_BODY,
  MAX_EMAIL_SUBJECT,
  MAX_PUSH_BODY,
  MAX_PUSH_TITLE,
  MAX_SMS_LENGTH,
  type TemplateChannel,
  type TemplateDefinition,
  sampleVariables,
} from './template-registry';

/** `{{ name }}` — letters, digits and underscores, optional inner spaces. */
const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Every variable name a template uses, in first-use order, without duplicates. */
export function extractVariables(text: string | null | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  for (const m of text.matchAll(VARIABLE)) seen.add(m[1]);
  return [...seen];
}

export interface RenderOptions {
  /** Escape values for HTML (email bodies), except `rawHtml` names. */
  html?: boolean;
  /** Names whose values are pre-escaped HTML. */
  rawHtml?: ReadonlySet<string>;
}

/**
 * Substitutes `{{name}}` with `vars[name]`. A name with no value renders as
 * an empty string: a template can never leak a literal `{{…}}` to a customer.
 */
export function renderTemplate(
  text: string,
  vars: Record<string, string | number | null | undefined>,
  opts: RenderOptions = {},
): string {
  return text.replace(VARIABLE, (_m, name: string) => {
    const raw = vars[name];
    const value = raw === null || raw === undefined ? '' : String(raw);
    if (opts.html && !opts.rawHtml?.has(name)) return escapeHtml(value);
    return value;
  });
}

/**
 * Plain-text alternative of an HTML email body: block ends and `<br>` become
 * line breaks, tags are dropped, the five escaped entities are restored.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|tr|div|li|table|thead|tbody)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .join('\n');
}

export interface TemplateProblem {
  field: 'subject' | 'body';
  code: 'unknown_variable' | 'too_long' | 'required';
  message: string;
  variables?: string[];
}

/**
 * Checks an edited template against its definition: only allowed variables,
 * subject present where the channel needs one, and length limits measured on
 * the text rendered with the sample data (SMS: 3 segments, 459 characters).
 */
export function validateTemplate(
  def: TemplateDefinition,
  channel: TemplateChannel,
  subject: string | null,
  body: string,
): TemplateProblem[] {
  const problems: TemplateProblem[] = [];
  const allowed = new Set(def.variables.map((v) => v.name));

  for (const [field, text] of [
    ['subject', subject],
    ['body', body],
  ] as const) {
    const unknown = extractVariables(text).filter((n) => !allowed.has(n));
    if (unknown.length > 0) {
      problems.push({
        field,
        code: 'unknown_variable',
        variables: unknown,
        message: `Unknown variable${unknown.length > 1 ? 's' : ''} ${unknown
          .map((n) => `{{${n}}}`)
          .join(', ')}. Allowed: ${
          def.variables.length ? def.variables.map((v) => `{{${v.name}}}`).join(', ') : 'none'
        }.`,
      });
    }
  }

  if (!body.trim()) {
    problems.push({ field: 'body', code: 'required', message: 'The message cannot be empty.' });
  }
  if (channel !== 'sms' && !subject?.trim()) {
    problems.push({
      field: 'subject',
      code: 'required',
      message: channel === 'email' ? 'An email needs a subject.' : 'A push needs a title.',
    });
  }

  const sample = sampleVariables(def);
  const renderedBody = renderTemplate(body, sample);
  const renderedSubject = subject ? renderTemplate(subject, sample) : '';
  const limits: Record<TemplateChannel, { subject: number | null; body: number }> = {
    sms: { subject: null, body: MAX_SMS_LENGTH },
    email: { subject: MAX_EMAIL_SUBJECT, body: MAX_EMAIL_BODY },
    push: { subject: MAX_PUSH_TITLE, body: MAX_PUSH_BODY },
  };
  const limit = limits[channel];
  if (renderedBody.length > limit.body) {
    problems.push({
      field: 'body',
      code: 'too_long',
      message:
        channel === 'sms'
          ? `SMS is ${renderedBody.length} characters with sample data; the limit is ${MAX_SMS_LENGTH} (3 segments).`
          : `The message is ${renderedBody.length} characters with sample data; the limit is ${limit.body}.`,
    });
  }
  if (limit.subject !== null && renderedSubject.length > limit.subject) {
    problems.push({
      field: 'subject',
      code: 'too_long',
      message: `The ${channel === 'push' ? 'title' : 'subject'} is ${renderedSubject.length} characters with sample data; the limit is ${limit.subject}.`,
    });
  }
  return problems;
}
