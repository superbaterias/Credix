import {
  IsEmail,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePaymentRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(25)
  externalReference!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  amountMinor!: number;

  @IsIn(['188', '840'])
  currency!: '188' | '840';

  @IsEmail()
  @MaxLength(254)
  customerEmail!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  @Matches(/^[\p{L}\p{N} ._'\-]+$/u)
  cashUser!: string;
}
