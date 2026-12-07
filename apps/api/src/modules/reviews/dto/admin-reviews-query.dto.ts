import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { AdminListQueryDto } from '../../../common/pagination';
import { REVIEW_STATUSES } from './review.dto';

export const REVIEW_SORTS = ['created_at', 'rating'] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

/** Query for `GET /admin/reviews` — paginated moderation queue. */
export class AdminReviewsQueryDto extends AdminListQueryDto {
  @ApiPropertyOptional({
    enum: REVIEW_STATUSES,
    description: 'Filter by moderation status. An unknown value is ignored (no filter).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 5, description: 'Only reviews with this rating.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ enum: REVIEW_SORTS, default: 'created_at' })
  @IsOptional()
  @IsIn(REVIEW_SORTS)
  sort?: ReviewSort;
}
