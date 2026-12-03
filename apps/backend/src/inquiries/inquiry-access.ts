import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types';
import { grantsPermission } from '../auth/guards/permissions.guard';

export const assignmentPermission = 'inquiry.assign';
export const employeePermissions = ['admin.access', 'quotation.view', 'quotation.update'];

export function hasInquiryPermission(actor: AuthenticatedUser, code: string) {
  return actor.permissions.some((granted) => grantsPermission(granted, code));
}

export function canClaimInquiry(actor: AuthenticatedUser) {
  return employeePermissions.every((permission) => hasInquiryPermission(actor, permission));
}

export function inquiryScope(actor: AuthenticatedUser): { assignedToId?: number } {
  if (actor.role === 'CUSTOMER') {
    throw new ForbiddenException('Chỉ nhân viên được quản lý yêu cầu liên hệ.');
  }
  const handlesInquiries = actor.role === 'SALES_STAFF' || hasInquiryPermission(actor, 'quotation.update');
  return handlesInquiries && !hasInquiryPermission(actor, assignmentPermission)
    ? { assignedToId: actor.id }
    : {};
}
