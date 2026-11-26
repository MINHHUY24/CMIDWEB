import { IsIn } from 'class-validator';

export class UpdatePaymentStatusDto {
  @IsIn(['PAID', 'FAILED'])
  status!: 'PAID' | 'FAILED';
}
