/* Starts its own loopback fixture. There is intentionally no arbitrary target URL. */
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { startFixture } = require('./fixture.cjs');
const wait = (ms, signal) => new Promise((resolve) => {
  const stop = () => { clearTimeout(timer); resolve(); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', stop, { once: true });
});
const round = (value) => Math.round(value * 100) / 100;
function summary(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  const at = q => ordered.length ? round(ordered[Math.ceil(ordered.length * q) - 1]) : null;
  return { p50: at(.50), p95: at(.95), p99: at(.99) };
}

(async () => {
  const seconds = Number(process.env.CMID_FIXTURE_SECONDS || 4);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 60) throw new Error('CMID_FIXTURE_SECONDS must be between 1 and 60.');
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();

  async function run(admins, customers, streams) {
    const fixture = await startFixture();
    try {
    const cancel = new AbortController();
    const latencies = [];
    const deliveries = [];
    let failures = 0;
    const restErrorsByReason = {};
    const countRestError = (reason) => {
      failures++;
      restErrorsByReason[reason] = (restErrorsByReason[reason] ?? 0) + 1;
    };
    let opened = 0;
    let rejectedStreams = 0;
    let resyncs = 0;
    let reconciledNotifications = 0;
    const streamErrors = {};
    const start = performance.now();
    const rssBefore = process.memoryUsage.rss();
    const cpuBefore = process.cpuUsage();
    loop.reset();
    const identities = Array.from({ length: Math.max(admins, streams) }, (_, idx) => fixture.seed(idx + 1));
    const sentAt = [];

    async function stream(identity) {
      const rejected = (reason) => {
        rejectedStreams++;
        streamErrors[reason] = (streamErrors[reason] ?? 0) + 1;
      };
      try {
        const result = await fetch(`${fixture.url}/api/admin/events?tab=${identity.tab}`, { headers: { Cookie: identity.cookie }, signal: cancel.signal });
        if (!result.ok || !result.body) { await result.arrayBuffer(); rejected(`HTTP ${result.status}`); return; }
        opened++;
        const reader = result.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        let seen = 0;
        try {
          while (!cancel.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += value;
            let boundary;
            while ((boundary = buffer.indexOf('\n\n')) >= 0) {
              const event = buffer.slice(0, boundary);
              buffer = buffer.slice(boundary + 2);
              if (event.startsWith('event: notification.created\n')) {
                if (seen < sentAt.length) deliveries.push(performance.now() - sentAt[seen++]);
              } else if (event.startsWith('event: resync\n')) {
                resyncs++;
                // With instant fixture authentication, a renewal can defer one 500 ms batch.
                if (seen < sentAt.length) {
                  seen++;
                  reconciledNotifications++;
                }
              }
            }
          }
        } finally { reader.releaseLock(); }
      } catch (error) { if (!cancel.signal.aborted) rejected(error.cause?.code ?? error.name); }
    }

    const streamJobs = [];
    // Bounded opening batches model browser reconnect jitter and avoid timing a local SYN burst.
    for (let from = 0; from < streams; from += 25) {
      streamJobs.push(...identities.slice(from, Math.min(from + 25, streams)).map(stream));
      if (from + 25 < streams) await wait(30);
    }
    for (let i = 0; i < 80 && opened + rejectedStreams < streams; i++) await wait(50);
    const active = fixture.realtime.snapshot().active;
    const authChecksAtStart = fixture.authenticationChecks();
    let published = 0;
    const publish = setInterval(() => {
      sentAt.push(performance.now());
      for (let id = 1; id <= streams; id++) fixture.helpdesk.publishNotification({}, id);
      published += streams;
    }, 500);

    const workloadStart = performance.now();
    async function visitor(headers, routes, thinkTime) {
      await wait(Math.random() * thinkTime, cancel.signal);
      let step = 0;
      while (!cancel.signal.aborted) {
        const requested = performance.now();
        try {
          const response = await fetch(`${fixture.url}/api/${routes[step++ % routes.length]}`, { headers, signal: cancel.signal });
          await response.arrayBuffer();
          latencies.push(performance.now() - requested);
          if (!response.ok) countRestError(`HTTP ${response.status}`);
        } catch (error) {
          if (!cancel.signal.aborted) {
            countRestError(error.cause?.code ?? error.name);
            latencies.push(performance.now() - requested);
          }
        }
        await wait(thinkTime + Math.random() * thinkTime, cancel.signal);
      }
    }
    const jobs = [
      ...identities.slice(0, admins).map(({ token }) => visitor({ Authorization: `Bearer ${token}` },
        ['admin/access/customers', 'admin/helpdesk/tickets', 'admin/helpdesk/notifications', 'orders/admin', 'products/admin', 'inquiries/admin'], 350)),
      ...Array.from({ length: customers }, () => visitor({}, ['site-settings', 'products'], 650)),
    ];
    await wait(seconds * 1000);
    clearInterval(publish);
    const measuredSeconds = (performance.now() - workloadStart) / 1000;
    const rest = latencies.length;
    const restErrors = failures;
    const httpMs = summary(latencies);
    const activeBeforeClose = fixture.realtime.snapshot().active;
    const authRechecks = fixture.authenticationChecks() - authChecksAtStart;
    for (let i = 0; i < 20 && deliveries.length + reconciledNotifications < sentAt.length * opened; i++) await wait(25);
    cancel.abort();
    await Promise.all([...streamJobs, ...jobs]);
    for (let i = 0; i < 20 && fixture.realtime.snapshot().active > 0; i++) await wait(25);
    for (const identity of identities) fixture.revoke(identity.token);
    const cpu = process.cpuUsage(cpuBefore);
    const result = { fixture: true, admins, customers, streams, opened, rejectedStreams, streamErrors, active,
      activeBeforeClose, authRechecks, activeAfterClose: fixture.realtime.snapshot().active,
      published, deliveries: deliveries.length, resyncs, reconciledNotifications, rest, failures: restErrors, restErrorsByReason,
      requestedSeconds: seconds, measuredSeconds: round(measuredSeconds), rps: round(rest / measuredSeconds),
      httpMs, realtimeMs: summary(deliveries), openAndLoadMs: round(performance.now() - start),
      rssDeltaBytes: process.memoryUsage.rss() - rssBefore, rssBytes: process.memoryUsage.rss(), cpuMs: round((cpu.user + cpu.system) / 1000),
      loopP95Ms: round(loop.percentile(95) / 1e6), database: 'none' };
    console.log(JSON.stringify(result));
    if (restErrors || rejectedStreams || opened !== streams || activeBeforeClose !== streams || deliveries.length + reconciledNotifications !== published ||
        result.activeAfterClose !== 0 || measuredSeconds > seconds + 1) process.exitCode = 1;
    } finally { await fixture.close(); }
  }

  try {
    if (process.env.CMID_FIXTURE_MIXED_ONLY !== '1') {
      for (const n of [10, 25, 50, 100, 200]) await run(n, 0, 0);
      for (const n of [50, 100, 200, 300, 500]) await run(0, 0, n);
      for (const n of [50, 100, 200, 500]) await run(0, n, 0);
    }
    await run(100, 500, 300);
  } finally { loop.disable(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
