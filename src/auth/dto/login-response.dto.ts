import { ApiProperty } from '@nestjs/swagger';
import { userRole, UserRole } from '../../database/schema';

export class LoginUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  email: string;

  @ApiProperty({ enum: userRole.enumValues })
  role: UserRole;
}

export class LoginResponseDto {
  /** Send this token in the Authorization header. */
  accessToken: string;
  user: LoginUserDto;
}
