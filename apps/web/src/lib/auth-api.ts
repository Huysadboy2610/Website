import { UserRole } from '@pickleslot/shared';
import { apiFetch } from './api-client';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterCredentials {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  role: UserRole.CUSTOMER | UserRole.OWNER;
}

export interface AuthSessionResponse {
  accessToken: string;
  user: AuthUser;
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const response = await apiFetch<{ user: AuthUser }>('/api/auth/me');
  return response.user;
}
