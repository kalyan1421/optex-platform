import { ApiProperty } from '@nestjs/swagger';
import { Equals } from 'class-validator';

/** C1: body for `POST /me/delete` — an explicit `{ confirm: true }`. */
export class DeleteAccountDto {
  @ApiProperty({ enum: [true], description: 'Must be exactly true' })
  @Equals(true, { message: 'confirm must be true' })
  confirm!: true;
}
