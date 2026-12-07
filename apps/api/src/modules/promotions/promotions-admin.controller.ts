import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IMAGE_UPLOAD_MULTER_OPTIONS } from '../../common/image-upload';
import {
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { CreatePromoBannerDto } from './dto/create-promo-banner.dto';
import { CreatePromoCodeDto } from './dto/create-promo-code.dto';
import { AdminPromoCodesQueryDto } from './dto/admin-promo-codes-query.dto';
import { UpdatePromoBannerDto } from './dto/update-promo-banner.dto';
import { UpdatePromoCodeDto } from './dto/update-promo-code.dto';
import { PromotionsService } from './promotions.service';
import type { UploadedImage } from '../catalog/products.service';

/**
 * Super-admin management of promo codes and promo banners. Mounted at
 * `/api/admin`. Every route is gated by `promotions.read`/`promotions.write`
 * (`@RequirePermission`) on top of the global JWT guard.
 */
@ApiTags('promotions')
@Controller('admin')
export class PromotionsAdminController {
  constructor(private readonly promotions: PromotionsService) {}

  // ─── Promo codes ──────────────────────────────────────────────────────────

  /** List all promo codes, newest first. */
  @RequirePermission('promotions.read')
  @Get('promo-codes')
  @ApiOperation({ summary: 'List all promo codes' })
  @ApiOkResponse({
    description: 'Paginated promo codes ({ data, page, pageSize, total, totalPages })',
  })
  listCodes(@Query() query: AdminPromoCodesQueryDto): Promise<unknown> {
    return this.promotions.listCodes(query);
  }

  /** Create a new promo code. */
  @RequirePermission('promotions.write')
  @Post('promo-codes')
  @ApiOperation({ summary: 'Create a promo code' })
  @ApiOkResponse({ description: 'The created promo code' })
  createCode(
    @Body() dto: CreatePromoCodeDto,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<unknown> {
    return this.promotions.createCode(dto, actorUser);
  }

  /** Update an existing promo code. */
  @RequirePermission('promotions.write')
  @Patch('promo-codes/:id')
  @ApiOperation({ summary: 'Update a promo code' })
  @ApiOkResponse({ description: 'The updated promo code' })
  updateCode(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromoCodeDto,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<unknown> {
    return this.promotions.updateCode(id, dto, actorUser);
  }

  /** Delete a promo code. */
  @RequirePermission('promotions.write')
  @Delete('promo-codes/:id')
  @ApiOperation({ summary: 'Delete a promo code' })
  @ApiOkResponse({ description: 'Deletion confirmation' })
  deleteCode(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<{ id: string; deleted: true }> {
    return this.promotions.deleteCode(id, actorUser);
  }

  // ─── Promo banners ──────────────────────────────────────────────────────

  /** List all promo banners ordered by `sort_order`. */
  @RequirePermission('promotions.read')
  @Get('promo-banners')
  @ApiOperation({ summary: 'List all promo banners' })
  @ApiOkResponse({ description: 'Array of promo banners' })
  listBanners(): Promise<unknown[]> {
    return this.promotions.listBanners();
  }

  /** Upload a banner image. */
  @RequirePermission('promotions.write')
  @Post('promo-banners/upload')
  @ApiOperation({ summary: 'Upload a promo banner image' })
  @ApiConsumes('multipart/form-data')
  @ApiCreatedResponse({ description: 'Public URL of the uploaded image' })
  @UseInterceptors(FileInterceptor('file', IMAGE_UPLOAD_MULTER_OPTIONS))
  uploadBannerImage(@UploadedFile() file: UploadedImage): Promise<{ url: string }> {
    return this.promotions.uploadBannerImage(file);
  }

  /** Create a new promo banner. */
  @RequirePermission('promotions.write')
  @Post('promo-banners')
  @ApiOperation({ summary: 'Create a promo banner' })
  @ApiOkResponse({ description: 'The created promo banner' })
  createBanner(
    @Body() dto: CreatePromoBannerDto,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<unknown> {
    return this.promotions.createBanner(dto, actorUser);
  }

  /** Update an existing promo banner. */
  @RequirePermission('promotions.write')
  @Patch('promo-banners/:id')
  @ApiOperation({ summary: 'Update a promo banner' })
  @ApiOkResponse({ description: 'The updated promo banner' })
  updateBanner(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromoBannerDto,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<unknown> {
    return this.promotions.updateBanner(id, dto, actorUser);
  }

  /** Delete a promo banner. */
  @RequirePermission('promotions.write')
  @Delete('promo-banners/:id')
  @ApiOperation({ summary: 'Delete a promo banner' })
  @ApiOkResponse({ description: 'Deletion confirmation' })
  deleteBanner(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actorUser: AuthUser,
  ): Promise<{ id: string; deleted: true }> {
    return this.promotions.deleteBanner(id, actorUser);
  }
}
