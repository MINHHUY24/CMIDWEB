import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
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

  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown =>
    typeof value === 'string' ? (value === '' ? null : value.trim()) : value,
  )
  @IsString({ message: 'helpdesk.validation.team.invalid' })
  @MaxLength(120, { message: 'helpdesk.validation.team.invalid' })
  teamId?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }): unknown =>
    value === '' || value === null ? null : value,
  )
  @Type(() => Date)
  @IsDate({ message: 'helpdesk.validation.slaDeadline.invalid' })
  slaDeadline?: Date | null;
}
