import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { csvDocument } from '../../common/csv';
import { paginated, pageRange, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import type {
  AdminNewsletterQueryDto,
  NewsletterSource,
  NewsletterSubscriberDto,
} from './dto/engagement.dto';
import { isWellFormedUnsubscribeToken, normalizeEmail } from './engagement-rules';

interface SubscriberRow {
  id: string;
  email: string;
  source: NewsletterSource;
  consent_at: string;
  unsubscribed_at: string | null;
  created_at: string;
}

const COLUMNS = 'id, email, source, consent_at, unsubscribed_at, created_at';

/** Hard ceiling on CSV export rows, as for the other admin exports. */
export const NEWSLETTER_EXPORT_MAX_ROWS = 10_000;

function toDto(r: SubscriberRow): NewsletterSubscriberDto {
  return {
    id: r.id,
    email: r.email,
    source: r.source,
    consentAt: r.consent_at,
    unsubscribedAt: r.unsubscribed_at,
    createdAt: r.created_at,
  };
}

/**
 * Newsletter sign-ups (SPEC-12 D, migration 0103). Collect only.
 *
 * `subscribe` never tells the caller whether the address was already on the
 * list: new, already active and re-activated all resolve the same way, so the
 * form cannot be used to test which emails are customers.
 */
@Injectable()
export class NewsletterService {
  private readonly logger = new Logger(NewsletterService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async subscribe(rawEmail: string, source: NewsletterSource): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const db = this.supabase.client;

    const { data: existing, error: readError } = await db
      .from('newsletter_subscribers')
      .select('id, unsubscribed_at')
      .eq('email', email)
      .maybeSingle();
    if (readError) throw toHttpException(readError);

    if (!existing) {
      const { error } = await db.from('newsletter_subscribers').insert({ email, source });
      // 23505: a concurrent request inserted it first. Same outcome.
      if (error && error.code !== '23505') throw toHttpException(error);
      return;
    }

    if ((existing as { unsubscribed_at: string | null }).unsubscribed_at) {
      // Signing up again after unsubscribing is fresh consent.
      const now = new Date().toISOString();
      const { error } = await db
        .from('newsletter_subscribers')
        .update({ unsubscribed_at: null, consent_at: now, source, updated_at: now })
        .eq('id', (existing as { id: string }).id);
      if (error) throw toHttpException(error);
    }
  }

  /**
   * Marks the token's subscriber unsubscribed. Idempotent: an already
   * unsubscribed token answers the same. An unknown token is a 404 — the
   * token is 256 bits of randomness, so this reveals nothing about anyone.
   */
  async unsubscribe(token: string): Promise<void> {
    if (!isWellFormedUnsubscribeToken(token)) {
      throw new NotFoundException('This unsubscribe link is not valid');
    }
    const db = this.supabase.client;
    const { data, error } = await db
      .from('newsletter_subscribers')
      .select('id, unsubscribed_at')
      .eq('unsubscribe_token', token)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('This unsubscribe link is not valid');
    const row = data as { id: string; unsubscribed_at: string | null };
    if (row.unsubscribed_at) return;
    const now = new Date().toISOString();
    const { error: updateError } = await db
      .from('newsletter_subscribers')
      .update({ unsubscribed_at: now, updated_at: now })
      .eq('id', row.id)
      .is('unsubscribed_at', null);
    if (updateError) throw toHttpException(updateError);
  }

  async list(query: AdminNewsletterQueryDto): Promise<Paginated<NewsletterSubscriberDto>> {
    const { page, pageSize, from, to } = pageRange(query.page, query.pageSize);
    const { data, error, count } = await this.filtered(query, true).range(from, to);
    if (error) throw toHttpException(error);
    return paginated(((data ?? []) as SubscriberRow[]).map(toDto), page, pageSize, count);
  }

  async exportCsv(query: AdminNewsletterQueryDto): Promise<string> {
    const rows: NewsletterSubscriberDto[] = [];
    const chunk = 1000;
    for (let offset = 0; offset < NEWSLETTER_EXPORT_MAX_ROWS; offset += chunk) {
      const { data, error } = await this.filtered(query, false).range(offset, offset + chunk - 1);
      if (error) throw toHttpException(error);
      const batch = ((data ?? []) as SubscriberRow[]).map(toDto);
      rows.push(...batch);
      if (batch.length < chunk) break;
    }
    if (rows.length >= NEWSLETTER_EXPORT_MAX_ROWS) {
      this.logger.warn(`Newsletter export capped at ${NEWSLETTER_EXPORT_MAX_ROWS} rows`);
    }
    return csvDocument(
      ['email', 'status', 'source', 'consent_at', 'unsubscribed_at', 'created_at'],
      rows
        .slice(0, NEWSLETTER_EXPORT_MAX_ROWS)
        .map((r) => [
          r.email,
          r.unsubscribedAt ? 'unsubscribed' : 'active',
          r.source,
          r.consentAt,
          r.unsubscribedAt,
          r.createdAt,
        ]),
    );
  }

  private filtered(query: AdminNewsletterQueryDto, withCount: boolean) {
    let q = this.supabase.client
      .from('newsletter_subscribers')
      .select(COLUMNS, withCount ? { count: 'exact' } : undefined);
    const status = query.status ?? 'active';
    if (status === 'active') q = q.is('unsubscribed_at', null);
    else if (status === 'unsubscribed') q = q.not('unsubscribed_at', 'is', null);
    const term = sanitizeSearchTerm(query.search);
    if (term) q = q.ilike('email', `%${term}%`);
    const ascending = query.sortDir === 'asc';
    return q.order('created_at', { ascending }).order('id', { ascending });
  }
}
