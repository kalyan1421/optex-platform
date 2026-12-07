import { positiveIntEnv } from '../../common/env-int';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/decorators';
import { type ClientInfo, RequestClient } from '../../common/client-info';
import { CheckoutDto } from './dto/checkout.dto';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import {
  CheckoutResultView,
  OrderDetailView,
  OrderSummaryView,
  OrderTrackingView,
  PaginatedOrders,
} from './dto/order-views';
import { OrdersService } from './orders.service';
import { CancellationService } from './cancellation.service';
import { RequestCancellationDto } from './dto/request-cancellation.dto';

/**
 * C5: per-minute ceiling on checkout per caller (default 5). Every checkout
 * reserves stock until it is paid or expires, so this is the rate half of the
 * protection whose other half is the open-pending-orders cap in
 * `OrdersService`. Resolved per request so the e2e suite can raise it — same
 * idiom as `paymentInitRateLimit`.
 */
const checkoutRateLimit = (): number => positiveIntEnv('CHECKOUT_RATE_LIMIT', 5);

/**
 * Customer-facing checkout + order endpoints. Every route requires a valid JWT
 * (global auth guard; no `@Public()`). Orders are always scoped to the caller's
 * `customers.id`, resolved from the JWT — no order or customer id is ever
 * trusted from the client for ownership. Mounted under the global `api` prefix.
 */
@ApiTags('orders')
@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly cancellation: CancellationService,
  ) {}

  @Throttle({ default: { ttl: 60_000, limit: checkoutRateLimit } })
  @Post('checkout')
  @ApiOperation({
    summary: "Place an order from the caller's cart (server-side repricing)",
  })
  @ApiCreatedResponse({
    description: 'The created order plus a payment instruction block',
  })
  checkout(
    @CurrentUser('id') authUserId: string,
    @Body() dto: CheckoutDto,
    @RequestClient() client: ClientInfo,
  ): Promise<CheckoutResultView> {
    return this.orders.checkout(authUserId, dto, client.channel);
  }

  @Get('orders')
  @ApiOperation({ summary: "List the caller's order history (paginated)" })
  @ApiOkResponse({ description: 'Paginated order summaries, newest first' })
  listMyOrders(
    @CurrentUser('id') authUserId: string,
    @Query() query: ListOrdersQueryDto,
  ): Promise<PaginatedOrders<OrderSummaryView>> {
    return this.orders.listMyOrders(authUserId, query);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: "Get one of the caller's orders in full" })
  @ApiOkResponse({ description: 'Full order detail with line items' })
  getOrder(
    @CurrentUser('id') authUserId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailView> {
    return this.orders.getOrderDetail(authUserId, id);
  }

  @Get('orders/:id/tracking')
  @ApiOperation({
    summary: "Status timeline for one of the caller's orders",
  })
  @ApiOkResponse({
    description: 'Received → Processing → Dispatched → Delivered stage timeline',
  })
  getTracking(
    @CurrentUser('id') authUserId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderTrackingView> {
    return this.orders.getTracking(authUserId, id);
  }

  @Get('orders/:id/cancellation')
  @ApiOperation({
    summary: 'Whether the caller may still cancel this order, and any open request',
  })
  @ApiOkResponse({ description: 'Eligibility and the latest request, if any' })
  cancellationStatus(
    @CurrentUser('id') authUserId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cancellation.statusFor(authUserId, id);
  }

  @Post('orders/:id/cancellation')
  @ApiOperation({ summary: "Request cancellation of the caller's order" })
  @ApiCreatedResponse({ description: 'The recorded request — pending an admin decision' })
  requestCancellation(
    @CurrentUser('id') authUserId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestCancellationDto,
  ) {
    return this.cancellation.request(authUserId, id, dto.reason, dto.reasonCode);
  }
}
