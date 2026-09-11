import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../generated/prisma/client';
import type { AuthenticatedRequest, AuthenticatedUser } from '../auth.types';
import { RolesGuard } from './roles.guard';

function contextFor(user: AuthenticatedUser): ExecutionContext {
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user }) as AuthenticatedRequest,
    }),
  } as unknown as ExecutionContext;
}

function userWithRole(role: UserRole): AuthenticatedUser {
  return {
    id: 17,
    email: 'role-test@example.test',
    fullName: 'Role Test',
    avatarUrl: null,
    role,
    emailVerified: true,
  };
}

describe('RolesGuard', () => {
  const getAllAndOverride = jest.fn();
  const reflector = {
    getAllAndOverride,
  } as unknown as Reflector;
  const guard = new RolesGuard(reflector);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 403 when a CUSTOMER calls an admin endpoint', () => {
    getAllAndOverride.mockReturnValue([UserRole.SUPER_ADMIN]);

    expect(() =>
      guard.canActivate(contextFor(userWithRole(UserRole.CUSTOMER))),
    ).toThrow(ForbiddenException);
  });

  it('allows an authorized admin role', () => {
    getAllAndOverride.mockReturnValue([UserRole.SALES, UserRole.SUPER_ADMIN]);

    expect(
      guard.canActivate(contextFor(userWithRole(UserRole.SUPER_ADMIN))),
    ).toBe(true);
  });
});
