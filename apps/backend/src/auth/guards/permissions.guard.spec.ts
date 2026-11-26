import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequest, AuthenticatedUser } from '../auth.types';
import { PermissionsGuard } from './permissions.guard';

const user: AuthenticatedUser = {
  id: 7,
  email: 'staff@cmid.com.vn',
  fullName: 'Staff',
  avatarUrl: null,
  role: 'SALES_STAFF',
  permissions: [],
  emailVerified: true,
};

function contextFor(): ExecutionContext {
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user }) as AuthenticatedRequest,
    }),
  } as unknown as ExecutionContext;
}

describe('PermissionsGuard', () => {
  const getAllAndOverride = jest.fn();
  const findMany = jest.fn();
  const guard = new PermissionsGuard(
    { getAllAndOverride } as unknown as Reflector,
    { rolePermission: { findMany } } as unknown as PrismaService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('rejects an endpoint when the permission is not granted', async () => {
    getAllAndOverride.mockReturnValue(['payment.update']);
    findMany.mockResolvedValue([{ permission: { code: 'order.update' } }]);
    await expect(guard.canActivate(contextFor())).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows the wildcard permission without checking a role name', async () => {
    getAllAndOverride.mockReturnValue(['user.manage']);
    findMany.mockResolvedValue([{ permission: { code: '*' } }]);
    await expect(guard.canActivate(contextFor())).resolves.toBe(true);
  });
});
