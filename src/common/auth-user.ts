import type { UserRole } from '../database/schema';

export interface AuthUser {
  id: string;
  role: UserRole;
}
