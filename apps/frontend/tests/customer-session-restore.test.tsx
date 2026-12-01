import { act, cleanup, render, screen } from '@testing-library/react'
import { useContext } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { UserContext } from '../src/controllers/state/NguoiDungContext'
import { UserProvider } from '../src/controllers/state/NguoiDungProvider'
import { refreshCustomerAuthSession } from '../src/services/auth.service'

vi.mock('../src/services/auth.service', () => ({
  loginWithGoogleCredential: vi.fn(),
  logoutCustomerAuthSession: vi.fn(),
  refreshCustomerAuthSession: vi.fn(),
}))

vi.mock('../src/services/customer-profile.service', () => ({
  getCustomerProfile: vi.fn().mockRejectedValue(new Error('profile unavailable')),
  updateCustomerProfile: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('clears the customer session when its deadline is reached', async () => {
  vi.useFakeTimers()
  vi.mocked(refreshCustomerAuthSession).mockResolvedValue({
    accessToken: 'test-access-token',
    accessTokenExpiresIn: 900,
    sessionExpiresIn: 2,
    user: {
      id: '17', name: 'Khách kiểm thử', email: 'customer@example.test',
      role: 'CUSTOMER', permissions: [], emailVerified: true,
    },
  })

  await act(async () => { render(<UserProvider><SessionView /></UserProvider>) })
  expect(screen.getByText('Khách kiểm thử')).toBeTruthy()
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
  expect(screen.getByText('Đã đăng xuất')).toBeTruthy()
})

function SessionView() {
  const session = useContext(UserContext)
  return <p>{session?.isAuthLoading ? 'Đang khôi phục' : session?.user?.name ?? 'Đã đăng xuất'}</p>
}

it('restores the authenticated customer after the provider mounts again', async () => {
  vi.mocked(refreshCustomerAuthSession).mockResolvedValue({
    accessToken: 'test-access-token',
    accessTokenExpiresIn: 900,
    user: {
      id: '17', name: 'Khách kiểm thử', email: 'customer@example.test',
      role: 'CUSTOMER', permissions: [], emailVerified: true,
    },
  })

  const first = render(<UserProvider><SessionView /></UserProvider>)
  expect(await screen.findByText('Khách kiểm thử')).toBeTruthy()
  first.unmount()

  render(<UserProvider><SessionView /></UserProvider>)
  expect(await screen.findByText('Khách kiểm thử')).toBeTruthy()
  expect(refreshCustomerAuthSession).toHaveBeenCalledTimes(2)
})
