import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type {
  AdminTestimonialDto,
  CreateTestimonialDto,
  TestimonialDto,
  UpdateTestimonialDto,
} from './dto/engagement.dto';
import { cleanOptionalText, isAllowedPhotoUrl } from './engagement-rules';

interface TestimonialRow {
  id: string;
  name: string;
  location: string | null;
  quote: string;
  rating: number;
  photo_url: string | null;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

const COLUMNS =
  'id, name, location, quote, rating, photo_url, active, sort_order, created_at, updated_at';

/** The home page shows at most this many. */
export const PUBLIC_TESTIMONIAL_LIMIT = 12;

function toPublic(r: TestimonialRow): TestimonialDto {
  return {
    id: r.id,
    name: r.name,
    location: r.location,
    quote: r.quote,
    rating: r.rating,
    photoUrl: r.photo_url,
  };
}

function toAdmin(r: TestimonialRow): AdminTestimonialDto {
  return {
    ...toPublic(r),
    active: r.active,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function isMissingTable(code: string | undefined): boolean {
  return code === '42P01' || code === 'PGRST205';
}

/**
 * Customer testimonials (SPEC-12 D, migration 0102). Public read of active rows;
 * staff CRUD with `content.write`, every write audit-logged.
 */
@Injectable()
export class TestimonialsService {
  private readonly logger = new Logger(TestimonialsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /** Active rows by sort order. A missing table (pre-0102) reads as none. */
  async listPublic(): Promise<TestimonialDto[]> {
    const { data, error } = await this.supabase.client
      .from('testimonials')
      .select(COLUMNS)
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(PUBLIC_TESTIMONIAL_LIMIT);
    if (error) {
      if (isMissingTable(error.code)) {
        this.logger.error('testimonials is missing: apply migration 0102');
        return [];
      }
      throw toHttpException(error);
    }
    return ((data ?? []) as TestimonialRow[]).map(toPublic);
  }

  async listAdmin(): Promise<AdminTestimonialDto[]> {
    const { data, error } = await this.supabase.client
      .from('testimonials')
      .select(COLUMNS)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(500);
    if (error) throw toHttpException(error);
    return ((data ?? []) as TestimonialRow[]).map(toAdmin);
  }

  async create(dto: CreateTestimonialDto, actor: AuthUser): Promise<AdminTestimonialDto> {
    const row = {
      name: this.requiredText(dto.name, 'name'),
      location: cleanOptionalText(dto.location),
      quote: this.requiredQuote(dto.quote),
      rating: dto.rating ?? 5,
      photo_url: this.photo(dto.photoUrl),
      active: dto.active ?? true,
      sort_order: dto.sortOrder ?? 0,
      updated_by: actor.id,
    };
    const { data, error } = await this.supabase.client
      .from('testimonials')
      .insert(row)
      .select(COLUMNS)
      .single();
    if (error) throw toHttpException(error);
    const created = toAdmin(data as TestimonialRow);
    await this.auditLog.record({
      actor,
      action: 'testimonials.create',
      resourceType: 'testimonials',
      resourceId: created.id,
      after: created,
    });
    return created;
  }

  async update(
    id: string,
    dto: UpdateTestimonialDto,
    actor: AuthUser,
  ): Promise<AdminTestimonialDto> {
    const before = await this.get(id);
    const patch: Record<string, unknown> = {};
    if (dto.name !== undefined) patch.name = this.requiredText(dto.name, 'name');
    if (dto.location !== undefined) patch.location = cleanOptionalText(dto.location);
    if (dto.quote !== undefined) patch.quote = this.requiredQuote(dto.quote);
    if (dto.rating !== undefined) patch.rating = dto.rating;
    if (dto.photoUrl !== undefined) patch.photo_url = this.photo(dto.photoUrl);
    if (dto.active !== undefined) patch.active = dto.active;
    if (dto.sortOrder !== undefined) patch.sort_order = dto.sortOrder;
    if (Object.keys(patch).length === 0) return before;
    patch.updated_at = new Date().toISOString();
    patch.updated_by = actor.id;

    const { data, error } = await this.supabase.client
      .from('testimonials')
      .update(patch)
      .eq('id', id)
      .select(COLUMNS)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Testimonial not found');
    const after = toAdmin(data as TestimonialRow);
    await this.auditLog.record({
      actor,
      action: 'testimonials.update',
      resourceType: 'testimonials',
      resourceId: id,
      before,
      after,
    });
    return after;
  }

  async remove(id: string, actor: AuthUser): Promise<void> {
    const before = await this.get(id);
    const { error } = await this.supabase.client.from('testimonials').delete().eq('id', id);
    if (error) throw toHttpException(error);
    await this.auditLog.record({
      actor,
      action: 'testimonials.delete',
      resourceType: 'testimonials',
      resourceId: id,
      before,
    });
  }

  private async get(id: string): Promise<AdminTestimonialDto> {
    const { data, error } = await this.supabase.client
      .from('testimonials')
      .select(COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Testimonial not found');
    return toAdmin(data as TestimonialRow);
  }

  private requiredText(value: string, field: string): string {
    const v = cleanOptionalText(value);
    if (!v) throw new BadRequestException(`${field} must not be empty`);
    return v;
  }

  /** Quotes keep their line breaks; only the ends are trimmed. */
  private requiredQuote(value: string): string {
    const v = value.replace(/\r\n?/g, '\n').trim();
    if (!v) throw new BadRequestException('quote must not be empty');
    return v;
  }

  private photo(value: string | null | undefined): string | null {
    const v = cleanOptionalText(value);
    if (v === null) return null;
    if (!isAllowedPhotoUrl(v)) {
      throw new BadRequestException(
        'photoUrl must be an https URL or a storefront path starting with /',
      );
    }
    return v;
  }
}
