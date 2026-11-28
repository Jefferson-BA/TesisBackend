import {
  IsString,
  IsNotEmpty,
  IsInt,
  IsDateString,
  IsOptional,
  IsArray,
  ValidateNested,
  Equals,
  Min,
  ArrayMinSize,
  ArrayMaxSize,
  IsUUID,
  Matches,
  MaxLength,
  Max,
} from 'class-validator';

import { Transform, Type } from 'class-transformer';

class ReservationItemDto {
  @IsUUID()
  @IsNotEmpty()
  productId!: string;

  @IsInt()
  @Min(1)
  @IsNotEmpty()
  quantity!: number;
}

export class CreateReservationDto {
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha debe tener formato YYYY-MM-DD',
  })
  @IsNotEmpty()
  eventDate!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'La hora debe tener formato HH:mm',
  })
  @IsNotEmpty()
  serviceStartTime!: string;

  @IsInt()
  @Min(1)
  @Max(2147483647)
  @IsNotEmpty()
  guestsCount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  venueAddress!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  city!: string;

  @IsString()
  @IsOptional()
  additionalNotes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReservationItemDto)
  items!: ReservationItemDto[];

  @Equals(true, { message: 'Debe aceptar los Términos y Condiciones' })
  acceptedTerms!: boolean;

  @Equals(true, { message: 'Debe aceptar la Política de Privacidad' })
  acceptedPrivacy!: boolean;
}
