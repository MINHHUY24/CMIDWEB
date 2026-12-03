/* Run after building Nest. Requires standalone Playwright and a local Chrome. */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { strict as assert } from 'node:assert';

async function waitFor(check, ms = 4000) {
  const until = performance.now() + ms;
  while (!check() && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 50));
  assert(check());
}

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CMID_PLAYWRIGHT_MODULE || 'playwright');
const { startFixture } = require('./fixture.cjs');
const root = fileURLToPath(new URL('../../apps/frontend/', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'cmid-browser-perf-'));
const fixture = await startFixture();
const https = process.env.CMID_BROWSER_HTTP1 !== '1';
const port = 45175;
const base = `${https ? 'https' : 'http'}://localhost:${port}`;
let browser, vite;
const modes = ['customers', 'helpdesk', 'dashboard', 'orders', 'inquiries', 'products'];

const percentile = (values, q) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * q) - 1] ?? null;

try {
  process.env.CORS_ORIGINS = base;
  if (https) {
    process.env.CMID_LOCAL_H2 = '1';
    process.env.CMID_LOCAL_TLS_KEY = join(temp, 'localhost.key');
    process.env.CMID_LOCAL_TLS_CERT = join(temp, 'localhost.pem');
    process.env.CMID_LOCAL_API_PORT = String(fixture.port);
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost', '-keyout', process.env.CMID_LOCAL_TLS_KEY, '-out', process.env.CMID_LOCAL_TLS_CERT], { stdio: 'ignore' });
  }
  process.env.VITE_API_URL = '/api';
  vite = await createServer({ root, cacheDir: join(temp, 'vite'), logLevel: 'error',
    server: { host: 'localhost', port, strictPort: true, ...(!https ? { proxy: { '/api': fixture.url } } : {}) } });
  await vite.listen();
  browser = await chromium.launch({ executablePath: process.env.CMID_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });

  for (const count of (https ? [1, 2, 3, 5, 6, 10, 20] : [3, 6])) {
    const context = await browser.newContext({ ignoreHTTPSErrors: https });
    const observations = [];
    const usedProtocol = new Set();
    const apiConnections = new Set();
    let apiRequests = 0;
    let successfulStreams = 0;
    const begin = performance.now();
    try {
      const jobs = Array.from({ length: count }, async (_, i) => {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        cdp.on('Network.responseReceived', ({ response }) => {
          if (new URL(response.url).pathname.startsWith('/api/') && response.connectionId > 0) {
            apiConnections.add(response.connectionId);
          }
        });
        page.on('request', (req) => { if (new URL(req.url()).pathname.startsWith('/api/')) apiRequests++; });
        page.on('response', (res) => { if (res.ok() && new URL(res.url()).pathname === '/api/admin/events') successfulStreams++; });
        // The same view gives the canonical stable data request and DOM timing in each row of the matrix.
        const start = performance.now();
        try {
          await page.goto(`${base}/admin?view=customers`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
          await page.getByText('Tổng khách hàng', { exact: true }).waitFor({ timeout: 22_000 });
          const timing = await page.evaluate(() => {
            const entry = performance.getEntriesByType('resource').find((e) => e.name.endsWith('/api/admin/access/customers'));
            return entry ? { protocol: entry.nextHopProtocol, apiMs: entry.duration, ttfbMs: entry.responseStart - entry.requestStart,
              preRequestMs: entry.requestStart - entry.fetchStart } : null;
          });
          if (timing?.protocol) usedProtocol.add(timing.protocol);
          observations.push({ ms: performance.now() - start, timing });
        } catch { observations.push({ ms: null, timing: null }); }
      });
      await Promise.all(jobs);
      for (let i = 0; i < 20 && fixture.realtime.snapshot().active < count; i++) await new Promise(resolve => setTimeout(resolve, 100));
      const active = fixture.realtime.snapshot().active;
      const loaded = observations.filter((row) => row.ms !== null);
      const stats = (values) => Object.fromEntries([.5, .95, .99].map(q => [
        `p${q*100}`, values.length ? Math.round(percentile(values, q)) : null,
      ]));
      console.log(JSON.stringify({ fixture: true, count, loaded: loaded.length, active, successfulStreams, apiRequests,
        apiConnections: apiConnections.size, protocol: [...usedProtocol], domMs: stats(loaded.map(r => r.ms)),
        httpMs: stats(loaded.flatMap(r => r.timing ? [r.timing.apiMs] : [])),
        ttfbMs: stats(loaded.flatMap(r => r.timing ? [r.timing.ttfbMs] : [])),
        preRequestMs: stats(loaded.flatMap(r => r.timing ? [r.timing.preRequestMs] : [])),
        elapsedMs: Math.round(performance.now() - begin), rssBytes: process.memoryUsage.rss() }));
      if (https && (loaded.length !== count || active !== count || successfulStreams !== count || !usedProtocol.has('h2'))) process.exitCode = 1;
      if (!https && count === 6) {
        assert.equal(active, count);
        const [page, toClose] = context.pages();
        const initial = fixture.counts.get('/api/ready') ?? 0;
        const probe = page.evaluate(async () => (await fetch('/api/ready', { signal: AbortSignal.timeout(3000) })).ok);
        await new Promise(resolve => setTimeout(resolve, 500));
        assert.equal(fixture.counts.get('/api/ready') ?? 0, initial);
        await toClose.close();
        assert(await probe);
        console.log(JSON.stringify({ fixture: true, count, queuedForAtLeastMs: 500, probeSucceededAfterClose: true }));
      }
    } finally {
      await Promise.all(context.pages().map(page => page.close({ runBeforeUnload: true })));
      await context.close();
      for (let i = 0; i < 30 && fixture.realtime.snapshot().active; i++) await new Promise(resolve => setTimeout(resolve, 50));
      const remaining = fixture.realtime.snapshot().active;
      console.log(JSON.stringify({ fixture: true, afterCloseFor: count, remaining }));
      if (remaining) process.exitCode = 1;
    }
  }
  if (https) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      await Promise.all(modes.map(async view => (await context.newPage()).goto(`${base}/admin?view=${view}`, { waitUntil: 'domcontentloaded' })));
      for (let i = 0; i < 30 && fixture.realtime.snapshot().active < modes.length; i++) await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(fixture.realtime.snapshot().active, modes.length);
      console.log(JSON.stringify({ fixture: true, views: modes, active: fixture.realtime.snapshot().active }));
    } finally { await context.close(); }
    await waitFor(() => fixture.realtime.snapshot().active === 0);

    const sessionContext = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      const [first, second] = await Promise.all([sessionContext.newPage(), sessionContext.newPage()]);
      await Promise.all([first, second].map(page => page.goto(`${base}/admin?view=customers`)));
      for (const page of [first, second]) await page.getByText('Tổng khách hàng', { exact: true }).waitFor();
      const profiles = await Promise.all([first, second].map(page => page.locator('.admin-sidebar__profile strong').innerText()));
      const roles = await Promise.all([first, second].map(page => page.locator('.admin-sidebar__profile small').innerText()));
      assert.notEqual(profiles[0], profiles[1]);
      assert.notEqual(roles[0], roles[1]);
      await waitFor(() => fixture.realtime.snapshot().active === 2);

      const beforeNavigation = fixture.realtime.snapshot().opened;
      await first.getByRole('button', { name: 'Hỗ trợ IT' }).click();
      await first.waitForURL('**/admin?view=helpdesk');
      await first.getByRole('button', { name: 'Khách hàng' }).click();
      await first.getByText('Tổng khách hàng', { exact: true }).waitFor();
      assert.equal(fixture.realtime.snapshot().opened, beforeNavigation);

      await Promise.all([first, second].map(page => page.reload({ waitUntil: 'domcontentloaded' })));
      for (const page of [first, second]) await page.getByText('Tổng khách hàng', { exact: true }).waitFor();
      await waitFor(() => fixture.realtime.snapshot().active === 2);
      assert.deepEqual(await Promise.all([first, second].map(page => page.locator('.admin-sidebar__profile strong').innerText())), profiles);

      // An opener-created tab reproduces sessionStorage copying without touching Chrome's UI.
      const [clone] = await Promise.all([
        first.waitForEvent('popup'),
        first.evaluate(() => { window.open(location.href, '_blank'); }),
      ]);
      await clone.getByText('Tổng khách hàng', { exact: true }).waitFor();
      assert.equal(await clone.locator('.admin-sidebar__profile strong').innerText(), profiles[0]);
      await waitFor(() => fixture.realtime.snapshot().active === 3);
      await clone.close();
      await waitFor(() => fixture.realtime.snapshot().active === 2);

      const opened = fixture.realtime.snapshot().opened;
      const notifications = fixture.counts.get('/api/admin/helpdesk/notifications') ?? 0;
      await sessionContext.setOffline(true);
      fixture.interruptStreams();
      await waitFor(() => fixture.realtime.snapshot().active === 0);
      await sessionContext.setOffline(false);
      await waitFor(() => fixture.realtime.snapshot().active === 2 && fixture.realtime.snapshot().opened === opened + 2);
      await waitFor(() => (fixture.counts.get('/api/admin/helpdesk/notifications') ?? 0) >= notifications + 2);
      await first.getByRole('button', { name: 'Đăng xuất' }).click();
      await first.getByRole('button', { name: /đăng nhập/i }).waitFor();
      await waitFor(() => fixture.realtime.snapshot().active === 1);
      assert.equal(await second.locator('.admin-sidebar__profile strong').innerText(), profiles[1]);
      console.log(JSON.stringify({ fixture: true, isolatedProfiles: true, navigationKeptStream: true, simultaneousReloadKeptProfiles: true, openerCloneLoaded: true,
        reconnectedAfterOffline: 2, refetchedNotifications: true, logoutLeavesOtherStream: true }));
    } finally { await sessionContext.close(); }
    await waitFor(() => fixture.realtime.snapshot().active === 0);
  }
} finally {
  await browser?.close();
  await vite?.close();
  await fixture.close();
  rmSync(temp, { recursive: true, force: true });
}
