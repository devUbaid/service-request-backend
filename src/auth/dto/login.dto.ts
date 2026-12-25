import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  /** @example customer1@example.com */
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MinLength(1)
  // bcrypt only uses the first 72 bytes.
  @MaxLength(72)
  password: string;
}
