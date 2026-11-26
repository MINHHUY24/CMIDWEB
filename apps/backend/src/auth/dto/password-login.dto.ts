import { IsString, Matches, MaxLength } from 'class-validator';

export class PasswordLoginDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9._-]{1,63}$/i)
  username!: string;

  @IsString()
  @MaxLength(128)
  password!: string;
}
