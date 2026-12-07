import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, ValidateIf, ValidateNested } from 'class-validator';
import { LensSelectionDto } from '../../lenses/dto/lens-selection.dto';

/**
 * Body for `PATCH /cart/items/:id/lens` ("Change lenses"). `lens: null` takes
 * the lenses off (frame as sold). Ids only — the API prices the choice.
 */
export class UpdateCartItemLensDto {
  @ApiProperty({
    type: LensSelectionDto,
    nullable: true,
    description: 'New lens choice for the line, or null for the frame as sold.',
  })
  @IsDefined()
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => LensSelectionDto)
  lens!: LensSelectionDto | null;
}
