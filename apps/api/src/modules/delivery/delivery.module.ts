import { Module } from '@nestjs/common';
import { LensesModule } from '../lenses/lenses.module';
import { DeliveryAdminController, DeliveryController } from './delivery.controller';
import { DeliveryService } from './delivery.service';

/**
 * DELIVERY module (SPEC-12 F) — delivery zones and pickup stations
 * (migrations 0106–0107). Exported so checkout can quote the fee from the same
 * SQL function `place_order` charges with.
 */
@Module({
  imports: [LensesModule],
  controllers: [DeliveryController, DeliveryAdminController],
  providers: [DeliveryService],
  exports: [DeliveryService],
})
export class DeliveryModule {}
