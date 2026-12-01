import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('API origin', () => {
  it('uses the same-origin API on the Vercel deployment', async () => {
    vi.stubEnv('PROD', true)
    vi.stubEnv('VITE_API_URL', 'https://cmidweb.onrender.com/api')
    vi.stubGlobal('window', { location: { hostname: 'cmidweb.vercel.app' } })
    vi.resetModules()

    const { getApiBaseUrl } = await import('../src/services/api')
    expect(getApiBaseUrl('/auth/refresh')).toBe('/api')
    expect(getApiBaseUrl('/admin/helpdesk/events')).toBe('/api')
    expect(getApiBaseUrl('/orders')).toBe('https://cmidweb.onrender.com/api')
  })

  it('preserves the configured API for localhost development', async () => {
    vi.stubEnv('PROD', false)
    vi.stubEnv('VITE_API_URL', 'http://localhost:3000/api')
    vi.stubGlobal('window', { location: { hostname: 'localhost' } })
    vi.resetModules()

    const { getApiBaseUrl } = await import('../src/services/api')
    expect(getApiBaseUrl('/auth/refresh')).toBe('http://localhost:3000/api')
  })
})
