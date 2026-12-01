import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  delete window.google
  vi.unstubAllEnvs()
  vi.resetModules()
})

it('prepares the custom button to open Google and passes the code to login', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id')
  let callback: ((response: { code?: string }) => void) | undefined
  const requestCode = vi.fn()
  window.google = { accounts: { oauth2: {
    initCodeClient: (config) => { callback = config.callback; return { requestCode } },
  } } }
  const { prepareGoogleSignIn } = await import('../src/controllers/state/NguoiDungProvider')
  const onCode = vi.fn()
  const open = await prepareGoogleSignIn(onCode, vi.fn(), vi.fn(), () => true)
  open?.()
  expect(requestCode).toHaveBeenCalledOnce()
  callback?.({ code: 'test-code' })
  expect(onCode).toHaveBeenCalledWith('test-code')
})

it('does not initialize Google after leaving the page', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id')
  const initCodeClient = vi.fn()
  window.google = { accounts: { oauth2: { initCodeClient } } }
  const { prepareGoogleSignIn } = await import('../src/controllers/state/NguoiDungProvider')
  await prepareGoogleSignIn(vi.fn(), vi.fn(), vi.fn(), () => false)
  expect(initCodeClient).not.toHaveBeenCalled()
})

it('shows One Tap and cancels it before opening the account chooser', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id')
  let callback: ((response: { credential?: string }) => void) | undefined
  const prompt = vi.fn()
  const cancel = vi.fn()
  const requestCode = vi.fn()
  window.google = { accounts: {
    id: { initialize: (config) => { callback = config.callback }, prompt, cancel },
    oauth2: { initCodeClient: () => ({ requestCode }) },
  } }
  const { prepareGoogleSignIn } = await import('../src/controllers/state/NguoiDungProvider')
  const onIdToken = vi.fn()
  const open = await prepareGoogleSignIn(vi.fn(), onIdToken, vi.fn(), () => true)
  expect(prompt).toHaveBeenCalledOnce()
  callback?.({ credential: 'test-id-token' })
  expect(onIdToken).toHaveBeenCalledWith('test-id-token')
  open?.()
  expect(cancel).toHaveBeenCalledOnce()
  expect(requestCode).toHaveBeenCalledOnce()
})

it('keeps the account chooser available if One Tap is unavailable', async () => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id')
  const requestCode = vi.fn()
  window.google = { accounts: {
    id: { initialize: vi.fn(), prompt: () => { throw new Error('One Tap unavailable') }, cancel: vi.fn() },
    oauth2: { initCodeClient: () => ({ requestCode }) },
  } }
  const { prepareGoogleSignIn } = await import('../src/controllers/state/NguoiDungProvider')
  const open = await prepareGoogleSignIn(vi.fn(), vi.fn(), vi.fn(), () => true)
  open?.()
  expect(requestCode).toHaveBeenCalledOnce()
})
