import {
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateRoleDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'admin.validation.role.name.minLength' })
  @MaxLength(100, { message: 'admin.validation.role.name.maxLength' })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'admin.validation.role.description.maxLength' })
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  permissionCodes?: string[];
}
