import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import { Permissions } from './decorators/permissions.decorator';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { hashInternalPassword } from './auth.service';
import { hasRequiredInternalPasswordComplexity } from './password-policy';
import { PrismaService } from '../prisma/prisma.service';

const INTERNAL_EMAIL_DOMAIN = '@cmid.com.vn';
const ADMIN_ACCESS_PERMISSION = 'admin.access';

@Controller('admin/access')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminAccessController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('users')
  @Permissions('user.manage')
  async listUsers() {
    const users = await this.prisma.user.findMany({
      where: { role: { not: 'CUSTOMER' } },
      orderBy: { createdAt: 'desc' },
      include: { roleDefinition: { select: { code: true, name: true } } },
    });
    return { users: users.map((user) => this.toAdminUser(user)) };
  }

  @Post('users')
  @Permissions('user.manage')
  async createUser(
    @Body() body: CreateAdminUserDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const email = `${body.username}${INTERNAL_EMAIL_DOMAIN}`;
    const [existing, role] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.role.findUnique({ where: { code: body.roleCode } }),
    ]);
    if (existing) throw new ConflictException('Tên đăng nhập đã được sử dụng.');
    if (!role) throw new NotFoundException('Vai trò không tồn tại.');
    if (role.code === 'CUSTOMER') {
      throw new BadRequestException(
        'Không thể tạo nhân viên với vai trò Khách hàng.',
      );
    }

    const user = await this.prisma.user.create({
      data: {
        email,
        fullName: body.fullName.trim(),
        passwordHash: await hashInternalPassword(body.password),
        role: role.code,
        roleId: role.id,
        isActive: body.isActive ?? true,
        emailVerified: true,
      },
      include: { roleDefinition: { select: { code: true, name: true } } },
    });
    await this.writeAudit(actor, 'user.create', 'users', String(user.id), {
      email,
      role: role.code,
    });
    return { user: this.toAdminUser(user) };
  }

  @Patch('users/:id')
  @Permissions('user.manage')
  async updateUser(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateAdminUserDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const current = await this.prisma.user.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Người dùng không tồn tại.');
    if (current.role === 'CUSTOMER') {
      throw new NotFoundException('Nhân viên không tồn tại.');
    }
    const role = body.roleCode
      ? await this.prisma.role.findUnique({ where: { code: body.roleCode } })
      : null;
    if (body.roleCode && !role)
      throw new NotFoundException('Vai trò không tồn tại.');
    if (role?.code === 'CUSTOMER') {
      throw new BadRequestException(
        'Không thể gán vai trò Khách hàng cho nhân viên.',
      );
    }
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        ...(body.fullName ? { fullName: body.fullName.trim() } : {}),
        ...(role ? { role: role.code, roleId: role.id } : {}),
        ...(typeof body.isActive === 'boolean'
          ? { isActive: body.isActive }
          : {}),
      },
      include: { roleDefinition: { select: { code: true, name: true } } },
    });
    await this.writeAudit(actor, 'user.update', 'users', String(user.id), {
      before: { role: current.role, isActive: current.isActive },
      after: { role: user.role, isActive: user.isActive },
    });
    return { user: this.toAdminUser(user) };
  }

  @Post('users/:id/reset-password')
  @Permissions('user.manage')
  async resetPassword(
    @Param('id', ParseIntPipe) id: number,
    @Body('password') password: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (typeof password !== 'string') {
      throw new ConflictException('admin.validation.password.complexity');
    }
    if (password.length > 128) {
      throw new ConflictException('admin.validation.password.maxLength');
    }
    if (!hasRequiredInternalPasswordComplexity(password)) {
      throw new ConflictException('admin.validation.password.complexity');
    }
    const current = await this.prisma.user.findUnique({
      where: { id },
      select: { role: true },
    });
    if (!current || current.role === 'CUSTOMER') {
      throw new NotFoundException('Nhân viên không tồn tại.');
    }
    await this.prisma.user.update({
      where: { id },
      data: { passwordHash: await hashInternalPassword(password) },
    });
    await this.writeAudit(actor, 'user.reset_password', 'users', String(id));
    return { ok: true };
  }

  @Delete('users/:id')
  @Permissions('user.manage')
  async deleteUser(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    if (id === actor.id) {
      throw new ConflictException('Không thể xóa tài khoản đang đăng nhập.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, fullName: true, role: true },
    });
    if (!user) throw new NotFoundException('Người dùng không tồn tại.');
    if (user.role === 'CUSTOMER') {
      throw new NotFoundException('Nhân viên không tồn tại.');
    }

    await this.prisma.user.delete({ where: { id } });
    await this.writeAudit(actor, 'user.delete', 'users', String(id), {
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    });
    return { ok: true };
  }

  @Get('customers')
  @Permissions('customer.view')
  async listCustomers() {
    const [customers, orders] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: 'CUSTOMER' },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
      this.prisma.order.findMany({
        select: {
          customerEmail: true,
          customerPhone: true,
          total: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const orderStatsByEmail = new Map<
      string,
      { orderCount: number; totalSpent: number; lastOrderPhone: string | null }
    >();
    for (const order of orders) {
      const email = order.customerEmail.toLocaleLowerCase('en-US');
      const current = orderStatsByEmail.get(email) ?? {
        orderCount: 0,
        totalSpent: 0,
        lastOrderPhone: null,
      };
      current.orderCount += 1;
      current.totalSpent += Number(order.total);
      current.lastOrderPhone ??= order.customerPhone;
      orderStatsByEmail.set(email, current);
    }

    return {
      customers: customers.map((customer) => {
        const stats = orderStatsByEmail.get(
          customer.email.toLocaleLowerCase('en-US'),
        );
        return {
          id: String(customer.id),
          name: customer.fullName,
          email: customer.email,
          phone: customer.phone ?? stats?.lastOrderPhone ?? null,
          isActive: customer.isActive,
          lastLoginAt: customer.lastLoginAt,
          createdAt: customer.createdAt,
          orderCount: stats?.orderCount ?? 0,
          totalSpent: stats?.totalSpent ?? 0,
        };
      }),
    };
  }

  @Patch('customers/:id')
  @Permissions('customer.manage')
  async updateCustomer(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateCustomerDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const current = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        fullName: true,
        phone: true,
        isActive: true,
      },
    });
    if (!current || current.role !== 'CUSTOMER') {
      throw new NotFoundException('Khách hàng không tồn tại.');
    }

    const customer = await this.prisma.user.update({
      where: { id },
      data: {
        ...(body.fullName ? { fullName: body.fullName.trim() } : {}),
        ...(typeof body.phone === 'string'
          ? { phone: body.phone.trim() || null }
          : {}),
        ...(typeof body.isActive === 'boolean'
          ? { isActive: body.isActive }
          : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    await this.writeAudit(actor, 'customer.update', 'customers', String(id), {
      before: {
        fullName: current.fullName,
        phone: current.phone,
        isActive: current.isActive,
      },
      after: {
        fullName: customer.fullName,
        phone: customer.phone,
        isActive: customer.isActive,
      },
    });
    return { customer };
  }

  @Get('roles')
  @Permissions('role.manage')
  async listRoles() {
    const roles = await this.prisma.role.findMany({
      orderBy: { name: 'asc' },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { users: true } },
      },
    });
    return {
      roles: roles.map((role) => ({
        id: role.id,
        code: role.code,
        name: role.name,
        description: role.description,
        isSystem: role.isSystem,
        userCount: role._count.users,
        permissions: role.permissions.map((entry) => entry.permission.code),
      })),
    };
  }

  @Post('roles')
  @Permissions('role.manage', 'permission.manage')
  async createRole(
    @Body() body: CreateRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const role = await this.saveRole(undefined, body);
    await this.writeAudit(actor, 'role.create', 'roles', role.id, {
      code: role.code,
      permissions: role.permissions,
    });
    return { role };
  }

  @Patch('roles/:id')
  @Permissions('role.manage', 'permission.manage')
  async updateRole(
    @Param('id') id: string,
    @Body() body: UpdateRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const role = await this.saveRole(id, body);
    await this.writeAudit(actor, 'role.update', 'roles', role.id, {
      permissions: role.permissions,
    });
    return { role };
  }

  @Delete('roles/:id')
  @Permissions('role.manage', 'permission.manage')
  async deleteRole(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { users: true } } },
    });
    if (!role) throw new NotFoundException('Vai trò không tồn tại.');
    if (role.isSystem || role._count.users > 0)
      throw new ConflictException(
        'Chỉ xóa được vai trò tự tạo chưa gán cho người dùng.',
      );
    await this.prisma.role.delete({ where: { id } });
    await this.writeAudit(actor, 'role.delete', 'roles', id, {
      code: role.code,
    });
    return { ok: true };
  }

  @Get('permissions')
  @Permissions('permission.manage')
  async listPermissions() {
    const permissions = await this.prisma.permission.findMany({
      orderBy: [{ groupName: 'asc' }, { name: 'asc' }],
    });
    return { permissions };
  }

  @Get('audit-logs')
  @Permissions('audit.view')
  async listAuditLogs() {
    return {
      logs: await this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    };
  }

  @Get('audit-logs/page')
  @Permissions('audit.view')
  async pageAuditLogs(
    @Query('cursor') cursor?: string,
    @Query('limit') rawLimit?: string,
    @Query('module') rawModule?: string,
    @Query('q') rawSearch?: string,
  ) {
    if (cursor !== undefined && (typeof cursor !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(cursor))) {
      throw new BadRequestException('Vị trí phân trang không hợp lệ.');
    }
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    if ((rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit))) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Số bản ghi mỗi trang phải từ 1 đến 100.');
    }
    if ([rawModule, rawSearch].some((value) => value !== undefined && (typeof value !== 'string' || value.length > 100))) {
      throw new BadRequestException('Bộ lọc hoặc từ khóa không hợp lệ.');
    }
    const module = rawModule?.trim();
    const search = rawSearch?.trim();
    const rows = await this.prisma.auditLog.findMany({
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      where: {
        ...(module ? { module } : {}),
        ...(search ? { OR: [
          { action: { contains: search, mode: 'insensitive' } },
          { entityType: { contains: search, mode: 'insensitive' } },
          { entityId: { contains: search, mode: 'insensitive' } },
        ] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: { id: true, actorId: true, action: true, module: true, entityType: true, entityId: true, createdAt: true },
    });
    const logs = rows.slice(0, limit);
    return { logs, nextCursor: rows.length > limit ? logs[limit - 1].id : null };
  }

  private async saveRole(
    id: string | undefined,
    body: CreateRoleDto | UpdateRoleDto,
  ) {
    const existing = id
      ? await this.prisma.role.findUnique({ where: { id } })
      : null;
    if (id && !existing) throw new NotFoundException('Vai trò không tồn tại.');

    // Every internal role can enter the admin console.  The remaining
    // permissions still control which views and actions it may use there.
    const permissionCodes = body.permissionCodes
      ? [
          ...new Set([
            ...body.permissionCodes,
            ...(!existing || existing.code !== 'CUSTOMER'
              ? [ADMIN_ACCESS_PERMISSION]
              : []),
          ]),
        ]
      : undefined;
    const permissions = permissionCodes
      ? await this.prisma.permission.findMany({
          where: { code: { in: permissionCodes } },
        })
      : [];
    if (permissionCodes && permissions.length !== permissionCodes.length)
      throw new NotFoundException('Có quyền không tồn tại.');
    if (id) {
      const updated = await this.prisma.role.update({
        where: { id },
        data: {
          ...(body.name ? { name: body.name.trim() } : {}),
          ...(typeof body.description !== 'undefined'
            ? { description: body.description?.trim() || null }
            : {}),
          ...(permissionCodes
            ? {
                permissions: {
                  deleteMany: {},
                  create: permissions.map((permission) => ({
                    permissionId: permission.id,
                  })),
                },
              }
            : {}),
        },
        include: {
          permissions: { include: { permission: true } },
          _count: { select: { users: true } },
        },
      });
      return {
        id: updated.id,
        code: updated.code,
        name: updated.name,
        description: updated.description,
        isSystem: updated.isSystem,
        userCount: updated._count.users,
        permissions: updated.permissions.map((entry) => entry.permission.code),
      };
    }
    const createBody = body as CreateRoleDto;
    const role = await this.prisma.role
      .create({
        data: {
          code: createBody.code,
          name: createBody.name.trim(),
          description: createBody.description?.trim() || null,
          isSystem: false,
          permissions: {
            create: permissions.map((permission) => ({
              permissionId: permission.id,
            })),
          },
        },
        include: {
          permissions: { include: { permission: true } },
          _count: { select: { users: true } },
        },
      })
      .catch((error: { code?: string }) => {
        if (error.code === 'P2002')
          throw new ConflictException('Mã vai trò đã tồn tại.');
        throw error;
      });
    return {
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      userCount: role._count.users,
      permissions: role.permissions.map((entry) => entry.permission.code),
    };
  }

  private async writeAudit(
    actor: AuthenticatedUser,
    action: string,
    module: string,
    entityId?: string,
    afterData?: object,
  ) {
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        action,
        module,
        entityId,
        afterData,
      },
    });
  }

  private toAdminUser(user: {
    id: number;
    email: string;
    fullName: string;
    isActive: boolean;
    lastLoginAt: Date | null;
    role: string;
    roleDefinition: { code: string; name: string } | null;
  }) {
    return {
      id: String(user.id),
      name: user.fullName,
      email: user.email,
      username: user.email.split('@')[0],
      roleCode: user.roleDefinition?.code ?? user.role,
      roleName: user.roleDefinition?.name ?? user.role,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
    };
  }
}
