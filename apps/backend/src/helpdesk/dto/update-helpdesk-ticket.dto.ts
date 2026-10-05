import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  HelpdeskTicketPriority,
  HelpdeskTicketStatus,
} from '../../generated/prisma/client';

export class UpdateHelpdeskTicketDto {
  @IsOptional()
  @IsEnum(HelpdeskTicketStatus, {
    message: 'helpdesk.validation.status.invalid',
  })
  status?: HelpdeskTicketStatus;

  @IsOptional()
  @IsEnum(HelpdeskTicketPriority, {
    message: 'helpdesk.validation.priority.invalid',
  })
  priority?: HelpdeskTicketPriority;

  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown =>
    value === '' || value === null ? null : value,
  )
  @Type(() => Number)
  @IsInt({ message: 'helpdesk.validation.assignee.invalid' })
  @Min(1, { message: 'helpdesk.validation.assignee.invalid' })
  @Max(2_147_483_647, { message: 'helpdesk.validation.assignee.invalid' })
  assigneeId?: number | null;
}
