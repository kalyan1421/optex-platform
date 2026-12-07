import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, RequirePermission } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { ClosuresService } from './closures.service';
import { ClosureDto, ClosureQueryDto, CreateClosureDto } from './dto/closure.dto';

/**
 * `/api/admin/appointment-closures` — public holidays and one-off closures
 * (wave 4, migration 0087). Read with `appointments.read`; add/remove with
 * `appointments.settings`. Branch-scoped callers are confined to their branch.
 */
@ApiTags('appointments')
@ApiBearerAuth()
@Controller('admin/appointment-closures')
export class AdminClosuresController {
  constructor(private readonly closures: ClosuresService) {}

  @RequirePermission('appointments.read')
  @Get()
  @ApiOperation({ summary: 'Closures from a date (default today), all-branch and per-branch' })
  @ApiOkResponse({ type: [ClosureDto] })
  list(@Query() query: ClosureQueryDto, @CurrentUser() user: AuthUser): Promise<ClosureDto[]> {
    return this.closures.list(query, user);
  }

  @RequirePermission('appointments.settings')
  @Post()
  @ApiOperation({
    summary: 'Add a closure (all day, or a time window)',
    description:
      'No appointment slot overlapping the closure is offered. Existing bookings are kept; ' +
      'contact those customers separately.',
  })
  @ApiCreatedResponse({ type: ClosureDto })
  create(@Body() dto: CreateClosureDto, @CurrentUser() user: AuthUser): Promise<ClosureDto> {
    return this.closures.create(dto, user);
  }

  @RequirePermission('appointments.settings')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a closure' })
  @ApiNoContentResponse()
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.closures.remove(id, user);
  }
}
