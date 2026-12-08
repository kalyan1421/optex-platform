import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import {
  NotificationTemplatesService,
  type TemplatePreview,
  type TemplateView,
} from '../notifications/templates/notification-templates.service';
import type { TemplateChannel } from '../notifications/templates/template-registry';
import { BroadcastService, type BroadcastView } from './broadcast.service';
import { BroadcastDto, TemplateInputDto } from './dto/messaging.dto';

/**
 * `/api/admin/notification-templates` — SPEC-12 E. Edit the text of customer
 * SMS, email and push messages. Permission `notifications.templates`
 * (Super Admin, Marketing). Every save is audit-logged.
 */
@ApiTags('messaging')
@ApiBearerAuth()
@Controller('admin/notification-templates')
export class AdminNotificationTemplatesController {
  constructor(private readonly templates: NotificationTemplatesService) {}

  @RequirePermission('notifications.templates')
  @Get()
  @ApiOperation({ summary: 'Every template with its built-in text and allowed variables' })
  list(): Promise<TemplateView[]> {
    return this.templates.list();
  }

  @RequirePermission('notifications.templates')
  @Post(':key/:channel/preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Render a draft with sample data and report validation problems' })
  preview(
    @Param('key') key: string,
    @Param('channel') channel: string,
    @Body() dto: TemplateInputDto,
  ): TemplatePreview {
    return this.templates.preview(key, channel as TemplateChannel, dto.subject ?? null, dto.body);
  }

  @RequirePermission('notifications.templates')
  @Put(':key/:channel')
  @ApiOperation({
    summary:
      'Save a template (400 TEMPLATE_INVALID on an unknown variable or an SMS over 459 characters)',
  })
  update(
    @Param('key') key: string,
    @Param('channel') channel: string,
    @Body() dto: TemplateInputDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TemplateView> {
    return this.templates.update(
      key,
      channel as TemplateChannel,
      { subject: dto.subject ?? null, body: dto.body },
      user,
    );
  }
}

/**
 * `/api/admin/notifications/broadcasts` — SPEC-12 E push broadcast.
 * Permission `notifications.broadcast` (Super Admin, Marketing).
 */
@ApiTags('messaging')
@ApiBearerAuth()
@Controller('admin/notifications')
export class AdminBroadcastController {
  constructor(private readonly broadcasts: BroadcastService) {}

  @RequirePermission('notifications.broadcast')
  @Post('broadcast')
  @HttpCode(202)
  @ApiOperation({
    summary:
      'Send a push to all app users or a branch’s customers (1 per 10 min: 429; FCM not configured: 503)',
  })
  send(@Body() dto: BroadcastDto, @CurrentUser() user: AuthUser): Promise<BroadcastView> {
    return this.broadcasts.send(dto, user);
  }

  @RequirePermission('notifications.broadcast')
  @Get('broadcasts')
  @ApiOperation({ summary: 'The 20 most recent broadcasts with their delivery counts' })
  list(): Promise<BroadcastView[]> {
    return this.broadcasts.list();
  }
}
