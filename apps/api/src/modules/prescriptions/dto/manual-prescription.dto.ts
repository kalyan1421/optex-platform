import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';
import { isOnStep, MANUAL_POWER_LIMITS as L } from '../manual-prescription.rules';

/** The value must sit on a `step` grid (0.25 D for powers, 0.5 mm for PD). */
function IsOnStep(step: number, validationOptions?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    registerDecorator({
      name: 'isOnStep',
      target: target.constructor,
      propertyName: propertyKey.toString(),
      constraints: [step],
      options: validationOptions,
      validator: {
        validate: (value: unknown) => typeof value === 'number' && isOnStep(value, step),
        defaultMessage: (args?: ValidationArguments) =>
          `${args?.property ?? 'value'} must be in steps of ${step}`,
      },
    });
  };
}

/**
 * Body for `POST /prescriptions/manual` — a prescription the customer types in
 * from the paper an optician gave them. `_od` is the right eye, `_os` the left.
 *
 * Each field is checked on its own here (type, range, step). The rules that
 * span fields — an axis needs a cylinder, PD is single or per eye — live in
 * `manual-prescription.rules.ts` so they can be unit-tested directly.
 *
 * JSON, not multipart: there is no file, so the numbers arrive as numbers.
 */
export class ManualPrescriptionDto {
  @ApiProperty({ description: 'Sphere, right eye (D)', example: -1.25 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.sphere.min)
  @Max(L.sphere.max)
  @IsOnStep(L.sphere.step)
  sphere_od!: number;

  @ApiProperty({ description: 'Sphere, left eye (D)', example: -1.5 })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.sphere.min)
  @Max(L.sphere.max)
  @IsOnStep(L.sphere.step)
  sphere_os!: number;

  @ApiPropertyOptional({ description: 'Cylinder, right eye (D)', example: -0.5 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.cyl.min)
  @Max(L.cyl.max)
  @IsOnStep(L.cyl.step)
  cyl_od?: number | null;

  @ApiPropertyOptional({ description: 'Cylinder, left eye (D)' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.cyl.min)
  @Max(L.cyl.max)
  @IsOnStep(L.cyl.step)
  cyl_os?: number | null;

  @ApiPropertyOptional({
    description: 'Axis, right eye (degrees). Required when the right cylinder is not 0.',
    example: 90,
  })
  @IsOptional()
  @IsInt()
  @Min(L.axis.min)
  @Max(L.axis.max)
  axis_od?: number | null;

  @ApiPropertyOptional({
    description: 'Axis, left eye (degrees). Required when the left cylinder is not 0.',
  })
  @IsOptional()
  @IsInt()
  @Min(L.axis.min)
  @Max(L.axis.max)
  axis_os?: number | null;

  @ApiPropertyOptional({ description: 'Reading addition, right eye (D)', example: 1.5 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.add.min)
  @Max(L.add.max)
  @IsOnStep(L.add.step)
  add_od?: number | null;

  @ApiPropertyOptional({ description: 'Reading addition, left eye (D)' })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.add.min)
  @Max(L.add.max)
  @IsOnStep(L.add.step)
  add_os?: number | null;

  @ApiPropertyOptional({
    description: 'Pupillary distance, both eyes (mm). Send this or pd_od + pd_os.',
    example: 62,
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.pd.min)
  @Max(L.pd.max)
  @IsOnStep(L.pd.step)
  pd?: number | null;

  @ApiPropertyOptional({ description: 'Pupillary distance, right eye (mm)', example: 31 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.pdPerEye.min)
  @Max(L.pdPerEye.max)
  @IsOnStep(L.pdPerEye.step)
  pd_od?: number | null;

  @ApiPropertyOptional({ description: 'Pupillary distance, left eye (mm)', example: 31 })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(L.pdPerEye.min)
  @Max(L.pdPerEye.max)
  @IsOnStep(L.pdPerEye.step)
  pd_os?: number | null;
}
