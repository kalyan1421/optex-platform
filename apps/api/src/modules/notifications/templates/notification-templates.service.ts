import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../../auth/auth-user';
import { toHttpException } from '../../../common/supabase-error';
import { SupabaseService } from '../../../supabase/supabase.service';
import { AuditLogService } from '../../audit-log/audit-log.service';
import {
  TEMPLATE_CHANNELS,
  TEMPLATE_DEFINITIONS,
  type TemplateChannel,
  type TemplateDefinition,
  type TemplateVariable,
  sampleVariables,
  templateDefinition,
} from './template-registry';
import {
  type TemplateProblem,
  htmlToText,
  renderTemplate,
  validateTemplate,
} from './template-render';

/** How long a read of `notification_templates` is trusted (SPEC-12 E: 60 s). */
export const TEMPLATE_CACHE_MS = 60_000;
/** After a failed read, built-in text is used for this long before trying again. */
const FAILED_READ_RETRY_MS = 10_000;

type Vars = Record<string, string | number | null | undefined>;

/** A message ready to send. `text` is the plain-text part of an email. */
export interface RenderedMessage {
  subject: string | null;
  body: string;
  text: string | null;
}

interface TemplateRow {
  key: string;
  channel: TemplateChannel;
  subject: string | null;
  body: string;
  updated_at: string;
  updated_by: string | null;
}

/** One (key, channel) as the admin page sees it. */
export interface TemplateView {
  key: string;
  channel: TemplateChannel;
  label: string;
  description: string;
  subject: string | null;
  body: string;
  defaultSubject: string | null;
  defaultBody: string;
  /** True when the stored text differs from the built-in text. */
  customised: boolean;
  variables: Array<Pick<TemplateVariable, 'name' | 'description' | 'sample'>>;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface TemplatePreview {
  subject: string | null;
  body: string;
  text: string | null;
  /** SMS only: characters and segments of the rendered sample. */
  length: number;
  segments: number | null;
  problems: TemplateProblem[];
}

const COLUMNS = 'key, channel, subject, body, updated_at, updated_by';
const rowKey = (key: string, channel: TemplateChannel) => `${key}:${channel}`;

/** GSM-7 segments: 160 for one message, 153 each once it is split. */
export function smsSegments(length: number): number {
  if (length === 0) return 0;
  return length <= 160 ? 1 : Math.ceil(length / 153);
}

/**
 * Editable notification text (SPEC-12 E, migration 0104).
 *
 * Senders call `render(key, channel, vars)`. The stored template is read from a
 * 60-second in-process cache; when there is no row, no table, or the database
 * cannot be read, the built-in text in `template-registry.ts` is used, so a
 * notification is never lost to this lookup. `render` never throws.
 *
 * Email bodies are HTML: variable values are HTML-escaped (except the
 * pre-escaped `rawHtml` ones), and a plain-text part is derived from the result.
 * SMS and push are plain text and are not escaped.
 */
@Injectable()
export class NotificationTemplatesService {
  private readonly logger = new Logger(NotificationTemplatesService.name);
  private cache: { rows: Map<string, TemplateRow>; expiresAt: number } | null = null;
  private inFlight: Promise<Map<string, TemplateRow>> | null = null;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  // ─── Sending ──────────────────────────────────────────────────────────────

  async render(key: string, channel: TemplateChannel, vars: Vars = {}): Promise<RenderedMessage> {
    const def = templateDefinition(key);
    const builtIn = def?.channels[channel];
    if (!def || !builtIn) {
      // A programming error, not a runtime state: the call site names a pair
      // the registry does not have. Say so loudly and send nothing odd.
      this.logger.error(`No notification template ${key}/${channel}`);
      return { subject: null, body: '', text: null };
    }

    let subject = builtIn.subject;
    let body = builtIn.body;
    try {
      const row = (await this.rows()).get(rowKey(key, channel));
      if (row && row.body.trim()) {
        subject = row.subject ?? builtIn.subject;
        body = row.body;
      }
    } catch (err) {
      this.logger.warn(
        `Template ${key}/${channel}: using built-in text (${(err as Error).message})`,
      );
    }
    return renderWith(def, channel, subject, body, vars);
  }

  /** Drops the cache so this replica sees an edit at once (others within 60 s). */
  invalidate(): void {
    this.cache = null;
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  async list(): Promise<TemplateView[]> {
    const rows = await this.readAll(true);
    const views: TemplateView[] = [];
    for (const def of TEMPLATE_DEFINITIONS) {
      for (const channel of TEMPLATE_CHANNELS) {
        const builtIn = def.channels[channel];
        if (!builtIn) continue;
        views.push(toView(def, channel, rows.get(rowKey(def.key, channel)) ?? null));
      }
    }
    return views;
  }

  preview(
    key: string,
    channel: TemplateChannel,
    subject: string | null,
    body: string,
  ): TemplatePreview {
    const def = this.definitionOr404(key, channel);
    const problems = validateTemplate(def, channel, subject, body);
    const rendered = renderWith(def, channel, subject, body, sampleVariables(def));
    const length = rendered.body.length;
    return {
      ...rendered,
      length,
      segments: channel === 'sms' ? smsSegments(length) : null,
      problems,
    };
  }

  async update(
    key: string,
    channel: TemplateChannel,
    input: { subject: string | null; body: string },
    user: AuthUser,
  ): Promise<TemplateView> {
    const def = this.definitionOr404(key, channel);
    const subject = channel === 'sms' ? null : (input.subject ?? '').replace(/\r\n?/g, '\n').trim();
    const body = input.body.replace(/\r\n?/g, '\n').trim();

    const problems = validateTemplate(def, channel, subject, body);
    if (problems.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'TEMPLATE_INVALID',
        message: problems.map((p) => p.message).join(' '),
        problems,
      });
    }

    const before = (await this.readAll(true)).get(rowKey(key, channel)) ?? null;
    const { data, error } = await this.supabase.client
      .from('notification_templates')
      .upsert(
        {
          key,
          channel,
          subject,
          body,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key,channel' },
      )
      .select(COLUMNS)
      .single<TemplateRow>();
    if (error) throw toHttpException(error);

    this.invalidate();
    await this.auditLog.record({
      actor: user,
      action: 'notification_templates.update',
      resourceType: 'notification_templates',
      resourceId: `${key}:${channel}`,
      before: before ? { subject: before.subject, body: before.body } : null,
      after: { subject: data.subject, body: data.body },
    });
    return toView(def, channel, data);
  }

  // ─── Internals ────────────────────────────────────────────────────────────

  private definitionOr404(key: string, channel: string): TemplateDefinition {
    const def = templateDefinition(key);
    if (!def || !(TEMPLATE_CHANNELS as readonly string[]).includes(channel)) {
      throw new NotFoundException('Unknown notification template');
    }
    if (!def.channels[channel as TemplateChannel]) {
      throw new NotFoundException(`Template ${key} has no ${channel} message`);
    }
    return def;
  }

  /** Cached rows for sending. Never throws: a failed read yields an empty map. */
  private async rows(): Promise<Map<string, TemplateRow>> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.rows;
    if (this.inFlight) return this.inFlight;

    this.inFlight = (async () => {
      try {
        const rows = await this.readAll(false);
        this.cache = { rows, expiresAt: Date.now() + TEMPLATE_CACHE_MS };
        return rows;
      } catch (err) {
        this.logger.error(
          `Could not read notification_templates; using built-in text: ${(err as Error).message}`,
        );
        const rows = this.cache?.rows ?? new Map<string, TemplateRow>();
        this.cache = { rows, expiresAt: Date.now() + FAILED_READ_RETRY_MS };
        return rows;
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }

  /**
   * Every stored row. A missing table (API deployed before 0104) is an empty
   * set either way; any other failure throws — as an HTTP error for the admin
   * page (`forAdmin`), as a plain error for the sender, which falls back.
   */
  private async readAll(forAdmin: boolean): Promise<Map<string, TemplateRow>> {
    const { data, error } = await this.supabase.client
      .from('notification_templates')
      .select(COLUMNS);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        this.logger.error('notification_templates is missing: apply migration 0104');
        return new Map();
      }
      if (forAdmin) throw toHttpException(error);
      throw new Error(error.message);
    }
    return new Map(((data ?? []) as TemplateRow[]).map((r) => [rowKey(r.key, r.channel), r]));
  }
}

function renderWith(
  def: TemplateDefinition,
  channel: TemplateChannel,
  subject: string | null,
  body: string,
  vars: Vars,
): RenderedMessage {
  const renderedSubject = subject ? renderTemplate(subject, vars).trim() : null;
  if (channel === 'email') {
    const rawHtml = new Set(def.variables.filter((v) => v.rawHtml).map((v) => v.name));
    const html = renderTemplate(body, vars, { html: true, rawHtml });
    return { subject: renderedSubject, body: html, text: htmlToText(html) };
  }
  return { subject: renderedSubject, body: renderTemplate(body, vars), text: null };
}

function toView(
  def: TemplateDefinition,
  channel: TemplateChannel,
  row: TemplateRow | null,
): TemplateView {
  const builtIn = def.channels[channel]!;
  const subject = row ? (row.subject ?? builtIn.subject) : builtIn.subject;
  const body = row && row.body.trim() ? row.body : builtIn.body;
  return {
    key: def.key,
    channel,
    label: def.label,
    description: def.description,
    subject,
    body,
    defaultSubject: builtIn.subject,
    defaultBody: builtIn.body,
    customised: subject !== builtIn.subject || body !== builtIn.body,
    variables: def.variables.map(({ name, description, sample }) => ({
      name,
      description,
      sample,
    })),
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by ?? null,
  };
}
