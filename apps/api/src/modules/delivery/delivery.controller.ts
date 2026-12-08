import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser, Public, RequirePermission } from '../../auth/decorators';
import {
  CreateDeliveryZoneDto,
  CreatePickupStationDto,
  UpdateDeliveryZoneDto,
  UpdatePickupStationDto,
} from './dto/delivery-zone.dto';
import type { DeliveryOptionsView } from './delivery-rules';
import { DeliveryService, DeliveryZoneView, PickupStationView } from './delivery.service';

/** Same generous ceiling as the other anonymous catalogue reads (F-01). */
const CATALOGUE_READ_LIMIT = Number(process.env.CATALOGUE_RATE_LIMIT ?? 2000);

/** SPEC-12 F: what checkout offers (storefront and app). */
@ApiTags('delivery')
@Controller('delivery')
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Throttle({ default: { ttl: 60_000, limit: CATALOGUE_READ_LIMIT } })
  @Public()
  @Get('options')
  @ApiOperation({
    summary: 'Active delivery zones, pickup stations and the flat-fee settings',
    description:
      'With no active zone, checkout charges the flat fee exactly as before (zones: []).',
  })
  @ApiOkResponse({ description: 'Delivery options' })
  options(): Promise<DeliveryOptionsView> {
    return this.delivery.options();
  }
}

/** SPEC-12 F: admin CRUD behind `/settings/delivery` (`settings.write`). */
@ApiTags('delivery')
@Controller('admin/delivery')
export class DeliveryAdminController {
  constructor(private readonly delivery: DeliveryService) {}

  @RequirePermission('settings.write')
  @Get('zones')
  @ApiOperation({ summary: 'All delivery zones, inactive included' })
  listZones(): Promise<DeliveryZoneView[]> {
    return this.delivery.listZones();
  }

  @RequirePermission('settings.write')
  @Post('zones')
  @ApiOperation({ summary: 'Create a delivery zone' })
  createZone(
    @Body() dto: CreateDeliveryZoneDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeliveryZoneView> {
    return this.delivery.createZone(dto, actor);
  }

  @RequirePermission('settings.write')
  @Patch('zones/:id')
  @ApiOperation({ summary: 'Update a delivery zone' })
  updateZone(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDeliveryZoneDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeliveryZoneView> {
    return this.delivery.updateZone(id, dto, actor);
  }

  @RequirePermission('settings.write')
  @Delete('zones/:id')
  @ApiOperation({ summary: 'Delete a delivery zone (409 while stations or orders use it)' })
  deleteZone(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ id: string; deleted: true }> {
    return this.delivery.deleteZone(id, actor);
  }

  @RequirePermission('settings.write')
  @Get('stations')
  @ApiOperation({ summary: 'All pickup stations, inactive included' })
  listStations(): Promise<PickupStationView[]> {
    return this.delivery.listStations();
  }

  @RequirePermission('settings.write')
  @Post('stations')
  @ApiOperation({ summary: 'Create a pickup station' })
  createStation(
    @Body() dto: CreatePickupStationDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<PickupStationView> {
    return this.delivery.createStation(dto, actor);
  }

  @RequirePermission('settings.write')
  @Patch('stations/:id')
  @ApiOperation({ summary: 'Update a pickup station' })
  updateStation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdatePickupStationDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<PickupStationView> {
    return this.delivery.updateStation(id, dto, actor);
  }

  @RequirePermission('settings.write')
  @Delete('stations/:id')
  @ApiOperation({ summary: 'Delete a pickup station (409 once an order used it)' })
  deleteStation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ id: string; deleted: true }> {
    return this.delivery.deleteStation(id, actor);
  }
}
