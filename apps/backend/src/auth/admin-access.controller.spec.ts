import { expect } from '@jest/globals';
import { AdminAccessController } from './admin-access.controller';
import { PrismaService } from '../prisma/prisma.service';

const roleWithPermissions = {
  id: 'role_showroom_manager',
  code: 'SHOWROOM_MANAGER',
  name: 'Quản lý showroom',
  description: null,
  isSystem: false,
  permissions: [
    { permission: { code: 'admin.access' } },
    { permission: { code: 'customer.view' } },
  ],
  _count: { users: 0 },
};

describe('AdminAccessController role permissions', () => {
  const role = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const permission = { findMany: jest.fn() };
  const controller = new AdminAccessController({
    role,
    permission,
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    permission.findMany.mockResolvedValue([
      { id: 'perm_admin_access', code: 'admin.access' },
      { id: 'perm_customer_view', code: 'customer.view' },
    ]);
    role.create.mockResolvedValue(roleWithPermissions);
    role.update.mockResolvedValue(roleWithPermissions);
  });

  it('automatically grants admin access when creating an internal role', async () => {
    await (
      controller as unknown as {
        saveRole: (id: undefined, body: object) => Promise<unknown>;
      }
    ).saveRole(undefined, {
      code: 'SHOWROOM_MANAGER',
      name: 'Quản lý showroom',
      permissionCodes: ['customer.view'],
    });

    expect(permission.findMany).toHaveBeenCalledWith({
      where: {
        code: { in: expect.arrayContaining(['admin.access', 'customer.view']) },
      },
    });
    expect(role.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          permissions: expect.objectContaining({
            create: expect.arrayContaining([
              { permissionId: 'perm_admin_access' },
            ]),
          }),
        }),
      }),
    );
  });

  it('keeps admin access when an existing internal role is edited', async () => {
    role.findUnique.mockResolvedValue({
      id: 'role_sales_staff',
      code: 'SALES_STAFF',
    });

    await (
      controller as unknown as {
        saveRole: (id: string, body: object) => Promise<unknown>;
      }
    ).saveRole('role_sales_staff', {
      permissionCodes: ['customer.view'],
    });

    expect(role.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          permissions: expect.objectContaining({
            create: expect.arrayContaining([
              { permissionId: 'perm_admin_access' },
            ]),
          }),
        }),
      }),
    );
  });
});
