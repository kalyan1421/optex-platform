import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import { positiveIntEnv } from '../../common/env-int';
import type { Paginated } from '../../common/pagination';
import {
  AdminNewsletterQueryDto,
  AdminTestimonialDto,
  CreateTestimonialDto,
  NewsletterAckDto,
  SubscribeNewsletterDto,
  SupportContactDto,
  TestimonialDto,
  UnsubscribeQueryDto,
  UpdateSupportContactDto,
  UpdateTestimonialDto,
  type NewsletterSubscriberDto,
} from './dto/engagement.dto';
import { NewsletterService } from './newsletter.service';
import { SupportContactService } from './support-contact.service';
import { TestimonialsService } from './testimonials.service';

/**
 * Sign-ups allowed per hour per caller (the anonymous bucket is the client IP).
 * Resolved per request, like `contactRateLimit`, so it stays overridable.
 */
const newsletterRateLimit = (): number => positiveIntEnv('NEWSLETTER_RATE_LIMIT', 5);

/**
 * SPEC-12 D public surface: testimonials, newsletter sign-up/unsubscribe and
 * the support contact (WhatsApp number). No auth on any of these.
 */
@ApiTags('engagement')
@Controller()
export class EngagementController {
  constructor(
    private readonly testimonials: TestimonialsService,
    private readonly newsletter: NewsletterService,
    private readonly support: SupportContactService,
  ) {}

  @Public()
  @Get('testimonials')
  @ApiOperation({ summary: 'Active testimonials, in display order (empty = hide the section)' })
  @ApiOkResponse({ type: [TestimonialDto] })
  listTestimonials(): Promise<TestimonialDto[]> {
    return this.testimonials.listPublic();
  }

  /**
   * Idempotent, and the same 200 whether the address is new, already on the
   * list or re-activated, so it cannot be used to probe who subscribed.
   */
  @Public()
  @Throttle({ default: { ttl: 3_600_000, limit: newsletterRateLimit } })
  @Post('newsletter')
  @HttpCode(200)
  @ApiOperation({ summary: 'Subscribe an email to the newsletter (5/hour per caller)' })
  @ApiOkResponse({ type: NewsletterAckDto })
  async subscribe(@Body() dto: SubscribeNewsletterDto): Promise<NewsletterAckDto> {
    await this.newsletter.subscribe(dto.email, dto.source ?? 'web_footer');
    return { ok: true };
  }

  @Public()
  @Get('newsletter/unsubscribe')
  @ApiOperation({ summary: 'Unsubscribe by the token from the unsubscribe link (idempotent)' })
  @ApiOkResponse({ type: NewsletterAckDto })
  async unsubscribe(@Query() query: UnsubscribeQueryDto): Promise<NewsletterAckDto> {
    await this.newsletter.unsubscribe(query.token);
    return { ok: true };
  }

  /** Contract used by the storefront and the mobile app: `{ whatsappNumber }`. */
  @Public()
  @Get('support/contact')
  @ApiOperation({ summary: 'Support contact: WhatsApp number (digits) or null when unset' })
  @ApiOkResponse({ type: SupportContactDto })
  supportContact(): Promise<SupportContactDto> {
    return this.support.get();
  }
}

/** Staff side. Testimonials and the WhatsApp number: `content.write`. */
@ApiTags('engagement')
@ApiBearerAuth()
@Controller('admin')
export class AdminEngagementController {
  constructor(
    private readonly testimonials: TestimonialsService,
    private readonly newsletter: NewsletterService,
    private readonly support: SupportContactService,
  ) {}

  // ── Testimonials ───────────────────────────────────────────────────────────

  @RequirePermission('content.write')
  @Get('testimonials')
  @ApiOperation({ summary: 'Every testimonial, active or not' })
  @ApiOkResponse({ type: [AdminTestimonialDto] })
  listTestimonials(): Promise<AdminTestimonialDto[]> {
    return this.testimonials.listAdmin();
  }

  @RequirePermission('content.write')
  @Post('testimonials')
  @ApiOperation({ summary: 'Add a testimonial (audit-logged)' })
  @ApiOkResponse({ type: AdminTestimonialDto })
  createTestimonial(
    @Body() dto: CreateTestimonialDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<AdminTestimonialDto> {
    return this.testimonials.create(dto, actor);
  }

  @RequirePermission('content.write')
  @Patch('testimonials/:id')
  @ApiOperation({ summary: 'Edit a testimonial (audit-logged)' })
  @ApiOkResponse({ type: AdminTestimonialDto })
  updateTestimonial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTestimonialDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<AdminTestimonialDto> {
    return this.testimonials.update(id, dto, actor);
  }

  @RequirePermission('content.write')
  @Delete('testimonials/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a testimonial (audit-logged)' })
  deleteTestimonial(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<void> {
    return this.testimonials.remove(id, actor);
  }

  // ── Support contact ─────────────────────────────────────────────────────────

  @RequirePermission('content.write')
  @Get('support/contact')
  @ApiOperation({ summary: 'The WhatsApp number shown on the storefront and app' })
  @ApiOkResponse({ type: SupportContactDto })
  getSupportContact(): Promise<SupportContactDto> {
    return this.support.get();
  }

  @RequirePermission('content.write')
  @Put('support/contact')
  @ApiOperation({ summary: 'Set or clear the WhatsApp number (audit-logged)' })
  @ApiOkResponse({ type: SupportContactDto })
  updateSupportContact(
    @Body() dto: UpdateSupportContactDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<SupportContactDto> {
    return this.support.update(dto.whatsappNumber, actor);
  }

  // ── Newsletter ──────────────────────────────────────────────────────────────

  @RequirePermission('newsletter.read')
  @Get('newsletter-subscribers')
  @ApiOperation({ summary: 'Newsletter subscribers (status, search, paging)' })
  listSubscribers(
    @Query() query: AdminNewsletterQueryDto,
  ): Promise<Paginated<NewsletterSubscriberDto>> {
    return this.newsletter.list(query);
  }

  @RequirePermission('newsletter.read')
  @Get('newsletter-subscribers/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="optex-newsletter-subscribers.csv"')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Newsletter subscribers as CSV (same filters, max 10k rows)' })
  @ApiOkResponse({ description: 'text/csv' })
  exportSubscribers(@Query() query: AdminNewsletterQueryDto): Promise<string> {
    return this.newsletter.exportCsv(query);
  }
}
