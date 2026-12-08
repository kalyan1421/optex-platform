import { Module } from '@nestjs/common';
import { AdminEngagementController, EngagementController } from './engagement.controller';
import { NewsletterService } from './newsletter.service';
import { SupportContactService } from './support-contact.service';
import { TestimonialsService } from './testimonials.service';

/**
 * SPEC-12 D, content and engagement: testimonials (0102), the WhatsApp support
 * number (app setting, 0102) and newsletter sign-ups (0103).
 */
@Module({
  controllers: [EngagementController, AdminEngagementController],
  providers: [TestimonialsService, NewsletterService, SupportContactService],
})
export class EngagementModule {}
