import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';

// ─── Testimonials ─────────────────────────────────────────────────────────────

/** Public shape (`GET /testimonials`). */
export class TestimonialDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  location!: string | null;

  @ApiProperty()
  quote!: string;

  @ApiProperty({ minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ nullable: true, type: String })
  photoUrl!: string | null;
}

/** Admin shape: the public fields plus state and audit columns. */
export class AdminTestimonialDto extends TestimonialDto {
  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  sortOrder!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class CreateTestimonialDto {
  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ maxLength: 80, nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(80)
  location?: string | null;

  @ApiProperty({ maxLength: 600 })
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  quote!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({
    description: 'https URL, or a storefront path such as /testimonials/jane.webp',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  photoUrl?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ default: 0, description: 'Lower first' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-10000)
  @Max(10000)
  sortOrder?: number;
}

/** Every field optional; only those sent change. */
export class UpdateTestimonialDto {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ maxLength: 80, nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(80)
  location?: string | null;

  @ApiPropertyOptional({ maxLength: 600 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  quote?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  photoUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-10000)
  @Max(10000)
  sortOrder?: number;
}

// ─── Newsletter ───────────────────────────────────────────────────────────────

export const NEWSLETTER_SOURCES = ['web_footer', 'mobile_app', 'other'] as const;
export type NewsletterSource = (typeof NEWSLETTER_SOURCES)[number];

export class SubscribeNewsletterDto {
  @ApiProperty({ maxLength: 254, example: 'jane@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Please enter a valid email address' })
  email!: string;

  @ApiPropertyOptional({ enum: NEWSLETTER_SOURCES, default: 'web_footer' })
  @IsOptional()
  @IsIn(NEWSLETTER_SOURCES)
  source?: NewsletterSource;
}

/** The same answer for a new, existing or re-activated address. */
export class NewsletterAckDto {
  @ApiProperty({ example: true })
  ok!: true;
}

export class UnsubscribeQueryDto {
  @ApiProperty({ description: 'Token from the unsubscribe link' })
  @IsString()
  @MaxLength(128)
  token!: string;
}

export const NEWSLETTER_STATUSES = ['active', 'unsubscribed', 'all'] as const;
export type NewsletterStatusFilter = (typeof NEWSLETTER_STATUSES)[number];

export class AdminNewsletterQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({ enum: NEWSLETTER_STATUSES, default: 'active' })
  @IsOptional()
  @IsIn(NEWSLETTER_STATUSES)
  status?: NewsletterStatusFilter;
}

/** Admin row. The unsubscribe token is never returned. */
export class NewsletterSubscriberDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ enum: NEWSLETTER_SOURCES })
  source!: NewsletterSource;

  @ApiProperty()
  consentAt!: string;

  @ApiProperty({ nullable: true, type: String })
  unsubscribedAt!: string | null;

  @ApiProperty()
  createdAt!: string;
}

// ─── Support contact ─────────────────────────────────────────────────────────

/**
 * `GET /support/contact`. The mobile app codes against exactly this shape:
 * `whatsappNumber` is digits only in international form, or null when unset.
 */
export class SupportContactDto {
  @ApiProperty({ nullable: true, type: String, example: '254712345678' })
  whatsappNumber!: string | null;
}

export class UpdateSupportContactDto {
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'WhatsApp number (e.g. 0712 345 678 or +254712345678); null or "" to hide',
  })
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(32)
  whatsappNumber!: string | null;
}
