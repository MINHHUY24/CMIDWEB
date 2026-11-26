import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { INTERNAL_PASSWORD_COMPLEXITY } from '../password-policy';

export class ChangeAdminPasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @Matches(INTERNAL_PASSWORD_COMPLEXITY, {
    message: 'admin.validation.password.complexity',
  })
  @MaxLength(128, { message: 'admin.validation.password.maxLength' })
  newPassword!: string;
}
