import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class PasswordLoginDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9._-]{1,63}$/i)
  username!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;
}
