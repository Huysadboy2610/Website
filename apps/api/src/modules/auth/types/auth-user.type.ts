import { UserRole } from '@pickleslot/shared';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}
