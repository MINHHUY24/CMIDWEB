import { IsEnum, IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';
import { InquiryStatus } from '../../generated/prisma/client';

export class UpdateContactInquiryDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsEnum(InquiryStatus)
  status?: InquiryStatus;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  assignedToId?: number | null;
}
