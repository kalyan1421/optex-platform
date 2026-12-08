import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  MAX_EMAIL_BODY,
  MAX_EMAIL_SUBJECT,
  MAX_PUSH_BODY,
  MAX_PUSH_TITLE,
} from '../../notifications/templates/template-registry';

/** Body for `PUT /admin/notification-templates/:key/:channel` and its preview. */
export class TemplateInputDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'Email subject or push title. Ignored for SMS.',
    maxLength: MAX_EMAIL_SUBJECT,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_EMAIL_SUBJECT)
  subject?: string | null;

  @ApiProperty({
    description:
      'Message text with {{variable}} placeholders. HTML for email; plain text for SMS and push.',
    maxLength: MAX_EMAIL_BODY,
  })
  @IsString()
  @MaxLength(MAX_EMAIL_BODY)
  body!: string;
}

export const BROADCAST_AUDIENCES = ['all', 'branch'] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];

/**
 * An in-app path: starts with a single `/`, then path/query characters only.
 * Rejects `//host` (protocol-relative) and any scheme, so a broadcast cannot
 * send customers off-site.
 */
export const BROADCAST_LINK_PATTERN = /^\/(?!\/)[A-Za-z0-9\-._~/?=&%]*$/;

/** Body for `POST /admin/notifications/broadcast`. */
export class BroadcastDto {
  @ApiProperty({ maxLength: MAX_PUSH_TITLE })
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PUSH_TITLE)
  title!: string;

  @ApiProperty({ maxLength: MAX_PUSH_BODY })
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PUSH_BODY)
  body!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'In-app path opened on tap, e.g. /offers or /products/<slug>.',
    example: '/offers',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(BROADCAST_LINK_PATTERN, {
    message: 'link must be an in-app path starting with /, e.g. /offers or /products/<slug>',
  })
  link?: string | null;

  @ApiProperty({ enum: BROADCAST_AUDIENCES })
  @IsIn(BROADCAST_AUDIENCES)
  audience!: BroadcastAudience;

  @ApiPropertyOptional({ format: 'uuid', description: 'Required when audience is branch.' })
  @ValidateIf((o: BroadcastDto) => o.audience === 'branch')
  @IsUUID()
  branchId?: string | null;
}
