import { IsIn } from 'class-validator';

export class UpdateContactInquiryDto {
  @IsIn(['NEW', 'IN_PROGRESS', 'RESPONDED', 'CLOSED'])
  status!: 'NEW' | 'IN_PROGRESS' | 'RESPONDED' | 'CLOSED';
}
