import { Module } from '@nestjs/common';
import { AdminContentController, ContentController } from './content.controller';
import { ContentService } from './content.service';

/** Wave 4: editable storefront policy text (migration 0088). */
@Module({
  controllers: [ContentController, AdminContentController],
  providers: [ContentService],
})
export class ContentModule {}
