import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  HelpdeskTicketCategory,
  HelpdeskTicketPriority,
} from '../../generated/prisma/client';

export class CreateHelpdeskTicketDto {
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(4, { message: 'helpdesk.validation.subject.minLength' })
  @MaxLength(180, { message: 'helpdesk.validation.subject.maxLength' })
  subject!: string;

  @IsEnum(HelpdeskTicketCategory, {
    message: 'helpdesk.validation.category.invalid',
  })
  category!: HelpdeskTicketCategory;

  @IsEnum(HelpdeskTicketPriority, {
    message: 'helpdesk.validation.priority.invalid',
  })
  priority!: HelpdeskTicketPriority;

  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @IsNotEmpty()
  @MinLength(4, { message: 'helpdesk.validation.message.minLength' })
  @MaxLength(8_000, { message: 'helpdesk.validation.message.maxLength' })
  description!: string;
}
