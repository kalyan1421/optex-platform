import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';

export const CUSTOMER_SORTS = ['created_at', 'full_name', 'email'] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];

/** Query for `GET /admin/customers` — paginated, searchable, sortable. */
export class AdminCustomersQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({ enum: CUSTOMER_SORTS, default: 'created_at' })
  @IsIn(CUSTOMER_SORTS)
  @IsOptional()
  sort?: CustomerSort;

  @ApiPropertyOptional({ enum: ['active', 'deactivated'] })
  @IsIn(['active', 'deactivated'])
  @IsOptional()
  status?: 'active' | 'deactivated';
}
