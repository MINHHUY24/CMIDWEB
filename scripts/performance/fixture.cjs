/* Local-only fixture. No Prisma instance, real account, checkout or external service. */
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { join } = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { UnauthorizedException } = require('@nestjs/common');
const dist = process.env.CMID_FIXTURE_BACKEND_DIST || join(__dirname, '../../apps/backend/dist');
const { AdminRealtimeController } = require(join(dist, 'realtime/admin-realtime.controller'));
const { AdminRealtimeService } = require(join(dist, 'realtime/admin-realtime.service'));
const { HelpdeskRealtimeService } = require(join(dist, 'helpdesk/helpdesk-realtime.service'));
const { InquiriesRealtimeService } = require(join(dist, 'inquiries/inquiries-realtime.service'));

async function startFixture() {
  const app = express();
  app.use(cookieParser());
  const sessions = new Map();
  const streamResponses = new Set();
  const counts = new Map();
  const helpdesk = new HelpdeskRealtimeService();
  const inquiries = new InquiriesRealtimeService();
  const realtime = new AdminRealtimeService(helpdesk, inquiries);
  let authenticationChecks = 0;
  const controller = new AdminRealtimeController({
    authenticateAdminRefreshSession(cookie) {
      authenticationChecks++;
      const actor = sessions.get(cookie);
      if (!actor) throw new UnauthorizedException();
      return Promise.resolve(actor);
    },
  }, realtime);

  const userDto = (actor) => ({ id: String(actor.id), name: actor.fullName, email: actor.email, role: actor.role,
    permissions: actor.permissions, emailVerified: true });
  const seed = (id, tab = randomUUID(), administrator = id === 1) => {
    const actor = { id, fullName: `Fixture ${id}`, email: `fixture-${id}@example.invalid`,
      role: administrator ? 'SUPER_ADMIN' : 'SALES_STAFF', permissions: administrator ? ['*'] : ['admin.access', 'helpdesk.access', 'customer.view', 'dashboard.view', 'order.view', 'quotation.view', 'quotation.update'] };
    const token = randomUUID();
    const cookie = `cmid_admin_refresh_${tab}=${token}`;
    sessions.set(token, actor);
    return { tab, token, cookie, user: userDto(actor) };
  };

  let browserActor = 0;
  app.use((req, _res, next) => {
    counts.set(req.path, (counts.get(req.path) ?? 0) + 1);
    next();
  });
  app.post('/api/auth/refresh', (_req, res) => res.sendStatus(401));
  app.post('/api/auth/admin/refresh', (req, res) => {
    const tab = req.get('x-cmid-auth-tab');
    if (!tab || !/^[A-Za-z0-9_-]{12,80}$/.test(tab)) return res.sendStatus(400);
    const currentToken = req.cookies[`cmid_admin_refresh_${tab}`];
    const current = sessions.get(currentToken);
    if (current) return res.json({ user: userDto(current), accessToken: currentToken, accessTokenExpiresIn: 3600 });
    const id = ++browserActor;
    const { user, token } = seed(id, tab, id % 2 === 1);
    res.cookie(`cmid_admin_refresh_${tab}`, token, { path: '/api', httpOnly: true });
    return res.json({ user, accessToken: token, accessTokenExpiresIn: 3600 });
  });
  app.post('/api/auth/admin/logout', (req, res) => {
    const tab = req.get('x-cmid-auth-tab');
    const cookie = `cmid_admin_refresh_${tab}`;
    sessions.delete(req.cookies[cookie]);
    res.clearCookie(cookie, { path: '/api', httpOnly: true });
    res.sendStatus(204);
  });
  app.get('/api/admin/events', async (req, res) => {
    try {
      await controller.events(req, res, req.query.tab);
      if (!res.destroyed && !res.writableEnded) {
        streamResponses.add(res);
        res.once('close', () => streamResponses.delete(res));
      }
    }
    catch (error) {
      if (!res.headersSent) res.sendStatus(typeof error.getStatus === 'function' ? error.getStatus() : 500);
      else res.end();
    }
  });
  for (const path of ['/api/site-settings', '/api/ready']) app.get(path, (_req, res) => res.json({}));
  app.get('/api/products', (_req, res) => res.json([]));
  app.use('/api', (req, res, next) => {
    const actor = sessions.get(req.get('authorization')?.replace(/^Bearer /, ''));
    if (!actor) return res.sendStatus(401);
    res.locals.actor = actor;
    next();
  });
  app.get('/api/auth/admin/me', (_req, res) => res.json({ user: userDto(res.locals.actor) }));
  const reads = {
    '/api/admin/access/customers': { customers: [] },
    '/api/admin/helpdesk/tickets': { tickets: [], canManage: false },
    '/api/admin/helpdesk/notifications': { notifications: [], unreadCount: 0 },
    '/api/admin/helpdesk/options': { agents: [], teams: [] },
    '/api/admin-workspace': { data: {}, updatedAt: null },
    '/api/inquiries/admin': { inquiries: [], assignees: [], canAssign: false, canClaim: true, canDelete: false },
    '/api/orders/admin': [], '/api/products/admin': [],
  };
  for (const [path, data] of Object.entries(reads)) app.get(path, (_req, res) => res.json(data));

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  return { port, url: `http://127.0.0.1:${port}`, seed, helpdesk, inquiries, realtime, counts,
    authenticationChecks: () => authenticationChecks,
    revoke: (token) => sessions.delete(token),
    interruptStreams() { for (const res of streamResponses) res.destroy(); },
    close() { realtime.onModuleDestroy(); server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); } };
}

module.exports = { startFixture };
