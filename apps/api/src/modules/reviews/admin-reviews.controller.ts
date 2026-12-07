import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { ReviewsService } from './reviews.service';
import { UpdateReviewDto } from './dto/update-review.dto';
import { AdminReviewDto, ReviewDto } from './dto/review.dto';
import { AdminReviewsQueryDto } from './dto/admin-reviews-query.dto';
import type { Paginated } from '../../common/pagination';

/**
 * Super-admin review moderation. Mounted at `/api/admin/reviews` (global prefix
 * applied in `main.ts`). Every route requires `reviews.moderate`, enforced by
 * the global `PermissionsGuard` via `@RequirePermission` — held by Super Admin
 * and Marketing.
 */
@ApiTags('reviews')
@ApiBearerAuth()
@RequirePermission('reviews.moderate')
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({ summary: 'List reviews (optionally filtered by status)' })
  @ApiOkResponse({ description: 'Paginated reviews ({ data, page, pageSize, total, totalPages })' })
  list(@Query() query: AdminReviewsQueryDto): Promise<Paginated<AdminReviewDto>> {
    return this.reviews.listForAdmin(query);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Moderate a review (approve / flag / set reply)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ReviewDto, description: 'The updated review' })
  moderate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReviewDto,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<ReviewDto> {
    return this.reviews.moderate(id, dto, actorUser);
  }
}
