import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class SendHelpdeskMessageDto {
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @IsNotEmpty()
  @MinLength(1, { message: 'helpdesk.validation.message.minLength' })
  @MaxLength(8_000, { message: 'helpdesk.validation.message.maxLength' })
  content!: string;
}
