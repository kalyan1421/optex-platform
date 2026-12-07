import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  CONTENT_BLOCK_KEYS,
  isContentBlockKey,
  type ContentBlockDto,
  type ContentBlockKey,
} from './dto/content-block.dto';

interface ContentRow {
  key: ContentBlockKey;
  markdown: string;
  updated_by: string | null;
  updated_at: string;
}

const COLUMNS = 'key, markdown, updated_by, updated_at';

function empty(key: ContentBlockKey): ContentBlockDto {
  return { key, markdown: '', updatedAt: null, updatedBy: null };
}

function toDto(r: ContentRow): ContentBlockDto {
  return { key: r.key, markdown: r.markdown, updatedAt: r.updated_at, updatedBy: r.updated_by };
}

/**
 * Editable storefront policy text (wave 4, migration 0088). Every key is
 * always answered: a key with no row comes back with empty markdown, which
 * the storefront treats as "show the built-in copy".
 */
@Injectable()
export class ContentService {
  private readonly logger = new Logger(ContentService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /** Every key, in a fixed order. A missing table (pre-0088) yields empty blocks. */
  async list(): Promise<ContentBlockDto[]> {
    const { data, error } = await this.supabase.client.from('content_blocks').select(COLUMNS);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        this.logger.error('content_blocks is missing: apply migration 0088');
        return CONTENT_BLOCK_KEYS.map(empty);
      }
      throw toHttpException(error);
    }
    const rows = new Map(((data ?? []) as ContentRow[]).map((r) => [r.key, r]));
    return CONTENT_BLOCK_KEYS.map((k) => {
      const row = rows.get(k);
      return row ? toDto(row) : empty(k);
    });
  }

  async get(key: string): Promise<ContentBlockDto> {
    if (!isContentBlockKey(key)) throw new NotFoundException('Unknown content block');
    const all = await this.list();
    return all.find((b) => b.key === key) ?? empty(key);
  }

  async update(key: string, markdown: string, user: AuthUser): Promise<ContentBlockDto> {
    if (!isContentBlockKey(key)) throw new NotFoundException('Unknown content block');
    const before = await this.get(key);
    // Normalise line endings and trailing whitespace; blank = built-in copy.
    const text = markdown.replace(/\r\n?/g, '\n').trimEnd();
    const { data, error } = await this.supabase.client
      .from('content_blocks')
      .upsert(
        { key, markdown: text, updated_by: user.id, updated_at: new Date().toISOString() },
        { onConflict: 'key' },
      )
      .select(COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const after = toDto(data as ContentRow);
    await this.auditLog.record({
      actor: user,
      action: 'content_blocks.update',
      resourceType: 'content_blocks',
      resourceId: key,
      before: { markdown: before.markdown, updatedAt: before.updatedAt },
      after: { markdown: after.markdown, updatedAt: after.updatedAt },
    });
    return after;
  }
}
