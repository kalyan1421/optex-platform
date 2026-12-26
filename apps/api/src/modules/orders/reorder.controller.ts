import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators';
import { ApiRequestId, RequestIdPipe } from '../../common/request-id';
import { ReorderService, type ReorderResultView } from './reorder.service';

/**
 * `POST /api/orders/:id/reorder` — "Buy again" (SPEC-06 R10).
 *
 * Customer route: requires a valid JWT (global auth guard, no `@Public()`) and
 * acts only on the caller's own order (404 otherwise). It writes to the
 * caller's own cart, so — like every `/cart` route — it needs no staff
 * permission and no audit-log entry.
 */
@ApiTags('orders')
@Controller('orders')
export class ReorderController {
  constructor(private readonly reorderService: ReorderService) {}

  @Post(':id/reorder')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Add the still-available items of one of the caller's orders to their cart",
  })
  @ApiRequestId()
  @ApiOkResponse({
    description:
      '`{ added, unavailable[], cart }` — `unavailable` lists discontinued, out-of-stock and partly-added lines',
  })
  @ApiNotFoundResponse({ description: 'Order not found (or not the caller’s)' })
  reorder(
    @CurrentUser('id') authUserId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('requestId', RequestIdPipe) requestId?: string,
  ): Promise<ReorderResultView> {
    return this.reorderService.reorder(authUserId, id, requestId);
  }
}
