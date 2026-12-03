import { AdminAccessController } from './admin-access.controller';
import type { PrismaService } from '../prisma/prisma.service';

describe('Audit log pagination', () => {
  const findMany = jest.fn();
  const controller = new AdminAccessController({ auditLog: { findMany } } as unknown as PrismaService);

  beforeEach(() => findMany.mockReset());

  it('returns stable boundaries and omits administrative snapshots', async () => {
    findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    await expect(controller.pageAuditLogs('prior', '2', 'orders', 'update')).resolves.toEqual({ logs: [{ id: 'a' }, { id: 'b' }], nextCursor: 'b' });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      cursor: { id: 'prior' }, skip: 1, take: 3, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      where: expect.objectContaining({ module: 'orders' }),
    }));
    expect(findMany.mock.calls[0][0].select).not.toHaveProperty('afterData');
  });

  it('rejects unsupported page sizes and cursors before querying', async () => {
    await expect(controller.pageAuditLogs(undefined, '101')).rejects.toMatchObject({ status: 400 });
    await expect(controller.pageAuditLogs('??', '5')).rejects.toMatchObject({ status: 400 });
    expect(findMany).not.toHaveBeenCalled();
  });
});
