import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { INTERNAL_PASSWORD_COMPLEXITY } from '../password-policy';

export class CreateAdminUserDto {
  @IsString()
  @MinLength(2, { message: 'admin.validation.fullName.minLength' })
  @MaxLength(120, { message: 'admin.validation.fullName.maxLength' })
  fullName!: string;

  @Transform(({ value }) =>
    String(value ?? '')
      .trim()
      .toLowerCase(),
  )
  @Matches(/^[a-z0-9][a-z0-9._-]{1,62}$/, {
    message: 'admin.validation.username.format',
  })
  username!: string;

  @IsString()
  @Matches(INTERNAL_PASSWORD_COMPLEXITY, {
    message: 'admin.validation.password.complexity',
  })
  @MaxLength(128, { message: 'admin.validation.password.maxLength' })
  password!: string;

  @IsString()
  @MaxLength(80, { message: 'admin.validation.roleCode.maxLength' })
  roleCode!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
