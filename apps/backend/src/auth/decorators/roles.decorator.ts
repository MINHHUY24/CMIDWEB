import { SetMetadata } from '@nestjs/common';
import { UserRole } from '../../generated/prisma/client';

export const ROLES_KEY = 'cmid:roles';

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
