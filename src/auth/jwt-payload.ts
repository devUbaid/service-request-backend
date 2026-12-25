import type { UserRole } from '../database/schema';

export interface JwtPayload {
  sub: string;
  role: UserRole;
}
