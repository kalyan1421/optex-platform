import { Module } from '@nestjs/common';
import { PushModule } from '../push/push.module';
import { BroadcastService } from './broadcast.service';
import {
  AdminBroadcastController,
  AdminNotificationTemplatesController,
} from './messaging.controller';

/**
 * SPEC-12 E — messaging admin: editable notification templates (the service
 * itself lives in the global `NotificationsModule`, which every sender uses)
 * and push broadcast (migrations 0104–0105).
 */
@Module({
  imports: [PushModule],
  controllers: [AdminNotificationTemplatesController, AdminBroadcastController],
  providers: [BroadcastService],
})
export class MessagingModule {}
