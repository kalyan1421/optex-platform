import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import {
  CreateLensOptionDto,
  UpdateDeliverySettingsDto,
  UpdateLensOptionDto,
} from './dto/lens-option.dto';
import { DeliverySettingsView, LensOptionView, LensesService } from './lenses.service';

/** Same generous ceiling as the other anonymous catalogue reads (F-01). */
const CATALOGUE_READ_LIMIT = Number(process.env.CATALOGUE_RATE_LIMIT ?? 2000);

/** Public lens configurator + delivery settings reads (storefront, app). */
@ApiTags('lenses')
@Controller()
export class LensesController {
  constructor(private readonly lenses: LensesService) {}

  @Throttle({ default: { ttl: 60_000, limit: CATALOGUE_READ_LIMIT } })
  @Public()
  @Get('lens-options')
  @ApiOperation({ summary: 'Active lens options (vision types, then coatings)' })
  @ApiOkResponse({ description: 'Array of lens options' })
  list(): Promise<LensOptionView[]> {
    return this.lenses.listActive();
  }

  @Throttle({ default: { ttl: 60_000, limit: CATALOGUE_READ_LIMIT } })
  @Public()
  @Get('delivery/settings')
  @ApiOperation({ summary: 'Delivery fee, free-delivery threshold, pickup and same-day flags' })
  @ApiOkResponse({ description: 'Delivery settings' })
  deliverySettings(): Promise<DeliverySettingsView> {
    return this.lenses.getDeliverySettings();
  }
}

/** Admin editor for lens options and delivery settings (`settings.write`). */
@ApiTags('lenses')
@Controller('admin')
export class LensesAdminController {
  constructor(private readonly lenses: LensesService) {}

  @RequirePermission('settings.write')
  @Get('lens-options')
  @ApiOperation({ summary: 'All lens options, including inactive' })
  list(): Promise<LensOptionView[]> {
    return this.lenses.listAll();
  }

  @RequirePermission('settings.write')
  @Post('lens-options')
  @ApiOperation({ summary: 'Create a lens option' })
  create(
    @Body() dto: CreateLensOptionDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<LensOptionView> {
    return this.lenses.createOption(dto, actor);
  }

  @RequirePermission('settings.write')
  @Patch('lens-options/:id')
  @ApiOperation({ summary: 'Update a lens option (price, name, active, order…)' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateLensOptionDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<LensOptionView> {
    return this.lenses.updateOption(id, dto, actor);
  }

  @RequirePermission('settings.write')
  @Delete('lens-options/:id')
  @ApiOperation({ summary: 'Delete a lens option' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ id: string; deleted: true }> {
    return this.lenses.deleteOption(id, actor);
  }

  @RequirePermission('settings.write')
  @Put('delivery/settings')
  @ApiOperation({ summary: 'Replace the delivery settings' })
  updateDelivery(
    @Body() dto: UpdateDeliverySettingsDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeliverySettingsView> {
    return this.lenses.updateDeliverySettings(dto, actor);
  }
}
