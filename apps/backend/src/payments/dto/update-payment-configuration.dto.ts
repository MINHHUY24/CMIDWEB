import { IsBoolean, IsIn, IsString, Matches, MaxLength } from 'class-validator';
import type { ReconciliationProvider } from '../payment-configuration';

export class UpdatePaymentConfigurationDto {
  @IsIn(['SEPAY', 'CASSO', 'MANUAL']) provider!: ReconciliationProvider;
  @IsBoolean() vietqrEnabled!: boolean;
  @IsBoolean() codEnabled!: boolean;
  @IsString() @Matches(/^(?:\d{6})?$/) bankBin!: string;
  @IsString() @MaxLength(80) bankName!: string;
  @IsString() @Matches(/^(?:\d{6,25})?$/) accountNumber!: string;
  @IsString() @MaxLength(160) accountName!: string;
}
