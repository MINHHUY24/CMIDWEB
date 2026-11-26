import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'cmid:permissions';

/** Declares every permission required to execute an endpoint. */
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
