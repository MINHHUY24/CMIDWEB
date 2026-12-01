import { IsString, MaxLength, MinLength } from 'class-validator';

export class GoogleCodeLoginDto {
  @IsString()
  @MinLength(10)
  @MaxLength(8192)
  code!: string;
}
