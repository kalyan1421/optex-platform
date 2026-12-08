import { Global, Module } from '@nestjs/common';
import { ContactController } from './contact.controller';
import { EmailService } from './email.service';
import { NotificationLogService } from './notification-log.service';
import { SmsService } from './sms.service';
import { NotificationTemplatesService } from './templates/notification-templates.service';

/**
 * Cross-cutting notifications module.
 *
 * Marked `@Global()` and exports `SmsService` + `EmailService` so other modules
 * (orders / payments / appointments) can inject them without a local import.
 * Also exposes the public contact-form endpoint at `/api/contact`.
 *
 * `NotificationLogService` is exported too — not for sending, which still goes
 * through the two channel services, but so the retry sweep in CronModule can
 * pull due rows (F-06).
 *
 * `NotificationTemplatesService` (SPEC-12 E) renders the editable text every
 * sender uses, with the built-in text as fallback.
 */
@Global()
@Module({
  controllers: [ContactController],
  providers: [SmsService, EmailService, NotificationLogService, NotificationTemplatesService],
  exports: [SmsService, EmailService, NotificationLogService, NotificationTemplatesService],
})
export class NotificationsModule {}
