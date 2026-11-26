import { IsEnum } from 'class-validator';
import { RefundStatus } from '../../generated/prisma/client';

export class UpdateRefundStatusDto {
  @IsEnum(RefundStatus)
  status!: RefundStatus;
}
