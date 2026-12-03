import {
  CanActivate,
  ForbiddenException,
  Injectable,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth.types';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

export function grantsPermission(granted: string, required: string) {
  return (
    granted === '*' ||
    granted === required ||
    (granted.endsWith('.*') && required.startsWith(granted.slice(0, -1)))
  );
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions?.length) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new ForbiddenException(
        'Bạn chưa được xác thực để thực hiện thao tác này.',
      );
    }

    const rows = await this.prisma.rolePermission.findMany({
      where: { role: { code: request.user.role } },
      select: { permission: { select: { code: true } } },
    });
    const grantedPermissions = rows.map((row) => row.permission.code);
    const isAllowed = requiredPermissions.every((required) =>
      grantedPermissions.some((granted) => grantsPermission(granted, required)),
    );

    if (!isAllowed) {
      throw new ForbiddenException(
        'Bạn không có quyền thực hiện thao tác này.',
      );
    }

    return true;
  }
}
