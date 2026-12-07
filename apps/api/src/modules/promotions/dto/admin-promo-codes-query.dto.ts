import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';

export const PROMO_CODE_SORTS = ['created_at', 'code', 'uses', 'expires_at'] as const;
export type PromoCodeSort = (typeof PROMO_CODE_SORTS)[number];

/**
 * Query for `GET /admin/promo-codes`. `status`: `active` = switched on and
 * not past `expires_at`; `expired` = past `expires_at`; `inactive` = switched off.
 */
export class AdminPromoCodesQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({ enum: PROMO_CODE_SORTS, default: 'created_at' })
  @IsOptional()
  @IsIn(PROMO_CODE_SORTS)
  sort?: PromoCodeSort;

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'expired'] })
  @IsOptional()
  @IsIn(['active', 'inactive', 'expired'])
  status?: 'active' | 'inactive' | 'expired';
}
