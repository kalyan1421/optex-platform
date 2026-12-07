import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import type { AuthUser } from '../../auth/auth-user';
import { CurrentUser } from '../../auth/decorators';
import { RequestClient, type ClientInfo } from '../../common/client-info';
import { ConsentsService, type ConsentStatus } from './consents.service';

/** Body for `POST /consents/health-data`: the version the customer was shown. */
export class AcceptConsentDto {
  @ApiProperty({ example: '2026-12-07' })
  @IsString()
  @Length(1, 40)
  version!: string;
}

/**
 * Customer consents. Mounted at `/api/consents`. Authenticated; always the
 * caller's own record.
 */
@ApiTags('consents')
@ApiBearerAuth()
@Controller('consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get('health-data')
  @ApiOperation({ summary: 'Current health-data consent text and whether I accepted it' })
  status(@CurrentUser() user: AuthUser): Promise<ConsentStatus> {
    return this.consents.status(user, 'health_data');
  }

  @Post('health-data')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Accept the health-data consent (409 CONSENT_VERSION_OUTDATED for an old version)',
  })
  accept(
    @CurrentUser() user: AuthUser,
    @Body() dto: AcceptConsentDto,
    @RequestClient() client: ClientInfo,
  ): Promise<ConsentStatus> {
    return this.consents.accept(user, 'health_data', dto.version, client.channel);
  }
}
