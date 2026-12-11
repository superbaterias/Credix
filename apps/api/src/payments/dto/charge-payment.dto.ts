import { IsInt, IsString, Length, Matches, Max, Min } from 'class-validator';

export class ChargePaymentDto {
  @IsString()
  @Length(16, 16)
  @Matches(/^\d{16}$/)
  cardNumber!: string;

  @IsString()
  @Matches(/^(0[1-9]|1[0-2])\/\d{4}$/)
  expiration!: string;

  @IsString()
  @Matches(/^\d{3}$/)
  cvv!: string;

  @IsInt()
  @Min(1)
  @Max(999)
  quota!: number;
}
