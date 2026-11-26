import { Transform } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateContactInquiryDto {
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @Transform(({ value }) =>
    String(value ?? '')
      .trim()
      .toLocaleLowerCase(),
  )
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(6)
  @MaxLength(30)
  phone!: string;

  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  subject!: string;

  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  message!: string;

  @IsBoolean()
  @Equals(true)
  consent!: boolean;
}
