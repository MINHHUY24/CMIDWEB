import { afterEach, expect, it, vi } from 'vitest';
import { apiFetch } from '../src/services/api';
import { clearAccessToken, setAccessToken } from '../src/services/auth-token';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearAccessToken('admin');
});

it('aborts queued reads at a deadline and never retries a timed-out write', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
  }));
  vi.stubGlobal('fetch', fetch);
  const check = expect(apiFetch('/products', { method: 'POST', timeoutMs: 500 })).rejects.toMatchObject({ status: 408 });
  await vi.advanceTimersByTimeAsync(500);
  await check;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('shares matching reads in one session and keeps different sessions separate', async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal('fetch', fetch);
  setAccessToken('fixture-alice', 'admin');
  const options = { authScope: 'admin' as const, dedupe: true };
  const alice = apiFetch('/auth/admin/me', options);
  expect(apiFetch('/auth/admin/me', options)).toBe(alice);
  setAccessToken('fixture-bob', 'admin');
  const bob = apiFetch('/auth/admin/me', options);
  expect(bob).not.toBe(alice);
  await Promise.all([alice, bob]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
