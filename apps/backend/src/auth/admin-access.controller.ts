import {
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
  UseGuards,
} from '@nestjs/common';
import type { AuthenticatedUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import { Permissions } from './decorators/permissions.decorator';
import { CreateAdminUserDto } from './dto/create-admin-user.dto';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { hashInternalPassword } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

const INTERNAL_EMAIL_DOMAIN = '@cmid.com.vn';

@Controller('admin/access')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminAccessController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('users')
  @Permissions('user.manage')
  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      include: { roleDefinition: { select: { code: true, name: true } } },
    });
    return { users: users.map((user) => this.toAdminUser(user)) };
  }

  @Post('users')
  @Permissions('user.manage')
  async createUser(@Body() body: CreateAdminUserDto, @CurrentUser() actor: AuthenticatedUser) {
    const email = `${body.username}${INTERNAL_EMAIL_DOMAIN}`;
    const [existing, role] = await Promise.all([
      this.prisma.user.findUnique({ where: { email } }),
      this.prisma.role.findUnique({ where: { code: body.roleCode } }),
    ]);
    if (existing) throw new ConflictException('Tên đăng nhập đã được sử dụng.');
    if (!role) throw new NotFoundException('Vai trò không tồn tại.');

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
    await this.writeAudit(actor, 'user.create', 'users', String(user.id), { email, role: role.code });
    return { user: this.toAdminUser(user) };
  }

  @Patch('users/:id')
  @Permissions('user.manage')
  async updateUser(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateAdminUserDto, @CurrentUser() actor: AuthenticatedUser) {
    const current = await this.prisma.user.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Người dùng không tồn tại.');
    const role = body.roleCode ? await this.prisma.role.findUnique({ where: { code: body.roleCode } }) : null;
    if (body.roleCode && !role) throw new NotFoundException('Vai trò không tồn tại.');
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        ...(body.fullName ? { fullName: body.fullName.trim() } : {}),
        ...(role ? { role: role.code, roleId: role.id } : {}),
        ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
      },
      include: { roleDefinition: { select: { code: true, name: true } } },
    });
    await this.writeAudit(actor, 'user.update', 'users', String(user.id), { before: { role: current.role, isActive: current.isActive }, after: { role: user.role, isActive: user.isActive } });
    return { user: this.toAdminUser(user) };
  }

  @Post('users/:id/reset-password')
  @Permissions('user.manage')
  async resetPassword(@Param('id', ParseIntPipe) id: number, @Body('password') password: string, @CurrentUser() actor: AuthenticatedUser) {
    if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
      throw new ConflictException('Mật khẩu phải có từ 10 đến 128 ký tự.');
    }
    const user = await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashInternalPassword(password) } }).catch(() => null);
    if (!user) throw new NotFoundException('Người dùng không tồn tại.');
    await this.writeAudit(actor, 'user.reset_password', 'users', String(id));
    return { ok: true };
  }

  @Delete('users/:id')
  @Permissions('user.manage')
  async deactivateUser(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: AuthenticatedUser) {
    if (id === actor.id) throw new ConflictException('Không thể tự khóa tài khoản đang đăng nhập.');
    const user = await this.prisma.user.update({ where: { id }, data: { isActive: false } }).catch(() => null);
    if (!user) throw new NotFoundException('Người dùng không tồn tại.');
    await this.writeAudit(actor, 'user.deactivate', 'users', String(id));
    return { ok: true };
  }

  @Get('roles')
  @Permissions('role.manage')
  async listRoles() {
    const roles = await this.prisma.role.findMany({
      orderBy: { name: 'asc' },
      include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
    });
    return { roles: roles.map((role) => ({ id: role.id, code: role.code, name: role.name, description: role.description, isSystem: role.isSystem, userCount: role._count.users, permissions: role.permissions.map((entry) => entry.permission.code) })) };
  }

  @Post('roles')
  @Permissions('role.manage', 'permission.manage')
  async createRole(@Body() body: CreateRoleDto, @CurrentUser() actor: AuthenticatedUser) {
    const role = await this.saveRole(undefined, body);
    await this.writeAudit(actor, 'role.create', 'roles', role.id, { code: role.code, permissions: body.permissionCodes });
    return { role };
  }

  @Patch('roles/:id')
  @Permissions('role.manage', 'permission.manage')
  async updateRole(@Param('id') id: string, @Body() body: UpdateRoleDto, @CurrentUser() actor: AuthenticatedUser) {
    const role = await this.saveRole(id, body);
    await this.writeAudit(actor, 'role.update', 'roles', role.id, { permissions: role.permissions });
    return { role };
  }

  @Delete('roles/:id')
  @Permissions('role.manage', 'permission.manage')
  async deleteRole(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
    if (!role) throw new NotFoundException('Vai trò không tồn tại.');
    if (role.isSystem || role._count.users > 0) throw new ConflictException('Chỉ xóa được vai trò tự tạo chưa gán cho người dùng.');
    await this.prisma.role.delete({ where: { id } });
    await this.writeAudit(actor, 'role.delete', 'roles', id, { code: role.code });
    return { ok: true };
  }

  @Get('permissions')
  @Permissions('permission.manage')
  async listPermissions() {
    const permissions = await this.prisma.permission.findMany({ orderBy: [{ groupName: 'asc' }, { name: 'asc' }] });
    return { permissions };
  }

  @Get('audit-logs')
  @Permissions('audit.view')
  async listAuditLogs() {
    return { logs: await this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }) };
  }

  private async saveRole(id: string | undefined, body: CreateRoleDto | UpdateRoleDto) {
    const permissionCodes = body.permissionCodes ? [...new Set(body.permissionCodes)] : undefined;
    const permissions = permissionCodes ? await this.prisma.permission.findMany({ where: { code: { in: permissionCodes } } }) : [];
    if (permissionCodes && permissions.length !== permissionCodes.length) throw new NotFoundException('Có quyền không tồn tại.');
    if (id) {
      const existing = await this.prisma.role.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Vai trò không tồn tại.');
      const updated = await this.prisma.role.update({
        where: { id },
        data: {
          ...(body.name ? { name: body.name.trim() } : {}),
          ...(typeof body.description !== 'undefined' ? { description: body.description?.trim() || null } : {}),
          ...(permissionCodes ? { permissions: { deleteMany: {}, create: permissions.map((permission) => ({ permissionId: permission.id })) } } : {}),
        },
        include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
      });
      return { id: updated.id, code: updated.code, name: updated.name, description: updated.description, isSystem: updated.isSystem, userCount: updated._count.users, permissions: updated.permissions.map((entry) => entry.permission.code) };
    }
    const createBody = body as CreateRoleDto;
    const role = await this.prisma.role.create({
      data: { code: createBody.code, name: createBody.name.trim(), description: createBody.description?.trim() || null, isSystem: false, permissions: { create: permissions.map((permission) => ({ permissionId: permission.id })) } },
      include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } },
    }).catch((error: { code?: string }) => {
      if (error.code === 'P2002') throw new ConflictException('Mã vai trò đã tồn tại.');
      throw error;
    });
    return { id: role.id, code: role.code, name: role.name, description: role.description, isSystem: role.isSystem, userCount: role._count.users, permissions: role.permissions.map((entry) => entry.permission.code) };
  }

  private async writeAudit(actor: AuthenticatedUser, action: string, module: string, entityId?: string, afterData?: object) {
    await this.prisma.auditLog.create({ data: { actorId: actor.id, actorEmail: actor.email, action, module, entityId, afterData } });
  }

  private toAdminUser(user: { id: number; email: string; fullName: string; isActive: boolean; lastLoginAt: Date | null; role: string; roleDefinition: { code: string; name: string } | null }) {
    return { id: String(user.id), name: user.fullName, email: user.email, username: user.email.split('@')[0], roleCode: user.roleDefinition?.code ?? user.role, roleName: user.roleDefinition?.name ?? user.role, isActive: user.isActive, lastLoginAt: user.lastLoginAt };
  }
}
