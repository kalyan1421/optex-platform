import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOkResponse, ApiOperation, ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators';
import type { AuthUser } from '../../auth/auth-user';
import { AccountService } from './account.service';
import { MeProfileDto } from './dto/me-profile.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';

/**
 * Authenticated customer self-service ("me"). Mounted at `/api/me` (global
 * prefix applied in `main.ts`). Both routes require a valid Supabase JWT;
 * the caller can only ever read/write their own profile because every query
 * is scoped to `@CurrentUser().id`.
 */
@ApiTags('account')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly account: AccountService) {}

  @Get()
  @ApiOperation({ summary: "Get the current customer's profile" })
  @ApiOkResponse({ type: MeProfileDto, description: 'Current profile' })
  getMe(@CurrentUser() user: AuthUser): Promise<MeProfileDto> {
    return this.account.getProfile(user);
  }

  @Patch()
  @ApiOperation({ summary: "Update the current customer's profile" })
  @ApiOkResponse({ type: MeProfileDto, description: 'Updated profile' })
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto): Promise<MeProfileDto> {
    return this.account.updateProfile(user, dto);
  }

  /**
   * C1: delete the caller's account. 204 on success; 409 `OPEN_ORDERS` while
   * an order is still open. Body must be `{ confirm: true }` so a stray POST
   * cannot do it. Throttled tightly: it is irreversible and calls GoTrue.
   */
  @Throttle({ default: { ttl: 60_000, limit: () => 3 } })
  @Post('delete')
  @HttpCode(204)
  @ApiOperation({ summary: "Delete the caller's account (anonymise + remove sign-in)" })
  async deleteMe(@CurrentUser() user: AuthUser, @Body() _dto: DeleteAccountDto): Promise<void> {
    await this.account.deleteAccount(user);
  }
}
