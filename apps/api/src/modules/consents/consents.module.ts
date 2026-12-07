import { Global, Module } from '@nestjs/common';
import { ConsentsController } from './consents.controller';
import { ConsentsService } from './consents.service';

/**
 * CONSENTS module (R5 clinic follow-ups): versioned health-data consent.
 * Global so the booking and prescription-upload paths can check it without
 * import edits in those modules.
 */
@Global()
@Module({
  controllers: [ConsentsController],
  providers: [ConsentsService],
  exports: [ConsentsService],
})
export class ConsentsModule {}
