import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

/** C9: body for `POST /payments/mock/complete` (PAYMENTS_MODE=mock only). */
export class MockCompleteDto {
  @ApiProperty({ description: 'Mock reference: `ws_MOCK_…` (M-Pesa) or `MOCK-…` (Pesapal)' })
  @IsString()
  @MaxLength(128)
  @Matches(/^(ws_MOCK_|MOCK-)[A-Za-z0-9-]+$/, {
    message: 'reference must be a test payment reference',
  })
  reference!: string;

  @ApiProperty({ enum: ['success', 'failure'] })
  @IsIn(['success', 'failure'])
  outcome!: 'success' | 'failure';
}
