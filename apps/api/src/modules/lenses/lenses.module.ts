import { Module } from '@nestjs/common';
import { LensesAdminController, LensesController } from './lenses.controller';
import { LensesService } from './lenses.service';

/**
 * LENSES module — lens configurator options and delivery settings (migration
 * 0058). Exported so the cart (pricing the view) and checkout (pre-checks)
 * read the same rows `place_order` prices against.
 */
@Module({
  controllers: [LensesController, LensesAdminController],
  providers: [LensesService],
  exports: [LensesService],
})
export class LensesModule {}
