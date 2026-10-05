import {
  IsArray,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateRoleDto {
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/, {
    message: 'admin.validation.role.codeFormat',
  })
  code!: string;

  @IsString()
  @MinLength(2, { message: 'admin.validation.role.name.minLength' })
  @MaxLength(100, { message: 'admin.validation.role.name.maxLength' })
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'admin.validation.role.description.maxLength' })
  description?: string;

  @IsArray()
  @IsString({ each: true })
  permissionCodes!: string[];
}
