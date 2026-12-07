import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';
import { PRESCRIPTION_STATUSES, type PrescriptionStatus } from './update-prescription-status.dto';

/**
 * Admin list filter for prescriptions. `customerId` narrows the list to a
 * single customer's prescriptions (the `prescriptions.customer_id` value, i.e.
 * the `customers.id` PK — not the auth user id). Wave 3 adds server-side
 * pages, search (customer name/email/phone) and a status filter.
 */
export class PrescriptionQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by customers.id (the prescriptions.customer_id value)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ enum: PRESCRIPTION_STATUSES })
  @IsOptional()
  @IsIn(PRESCRIPTION_STATUSES)
  status?: PrescriptionStatus;

  @ApiPropertyOptional({ enum: ['created_at', 'processed_at'], default: 'created_at' })
  @IsOptional()
  @IsIn(['created_at', 'processed_at'])
  sort?: 'created_at' | 'processed_at';
}
