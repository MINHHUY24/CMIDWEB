import type { Request } from 'express';

export type AuthenticatedUser = {
  id: number;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
  permissions: string[];
  emailVerified: boolean;
};

export type AuthenticatedRequest = Request & {
  user: AuthenticatedUser;
};

export type PublicAuthenticatedUser = {
  id: string;
  name: string;
  email: string;
  picture?: string;
  role: string;
  permissions: string[];
  emailVerified: boolean;
};

export type AuthLoginResponse = {
  accessToken: string;
  accessTokenExpiresIn: number;
  user: PublicAuthenticatedUser;
};

export function toPublicAuthenticatedUser(
  user: AuthenticatedUser,
): PublicAuthenticatedUser {
  return {
    id: String(user.id),
    name: user.fullName,
    email: user.email,
    ...(user.avatarUrl ? { picture: user.avatarUrl } : {}),
    role: user.role,
    permissions: user.permissions,
    emailVerified: user.emailVerified,
  };
}
