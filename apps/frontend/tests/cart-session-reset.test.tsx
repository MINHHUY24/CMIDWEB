/*
 * Vai trò: Kiểm thử tách giỏ guest/tài khoản và chuyển giỏ tại thời điểm đăng nhập.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CartProvider } from '../src/controllers/state/CartProvider'
import { useCart } from '../src/controllers/state/GioHangContext'
import type { Product } from '../src/models/product'
import {
  type AuthenticatedUser,
  type CustomerProfile,
  type UserContextValue,
  UserContext,
} from '../src/controllers/state/NguoiDungContext'

const LEGACY_CART_STORAGE_KEY = 'cmid-cart'
const GUEST_CART_STORAGE_KEY = 'cmid-cart:guest'
const ACCOUNT_CART_STORAGE_KEY = 'cmid-cart:account:customer-1'

const emptyProfile: CustomerProfile = {
  fullName: '',
  avatar: '',
  phone: '',
  birthDate: '',
  gender: '',
  city: '',
  district: '',
  ward: '',
  address: '',
}

const customer: AuthenticatedUser = {
  id: 'customer-1',
  name: 'Nguyễn Văn A',
  email: 'a@example.com',
  role: 'CUSTOMER',
  permissions: [],
  emailVerified: true,
}

const product: Product = {
  id: 7,
  sku: 'CMID-TEST-07',
  name: 'Sản phẩm thử nghiệm',
  slug: 'san-pham-thu-nghiem',
  description: null,
  price: '100000',
  stock: 10,
  availableStock: 10,
  unit: 'cái',
  saleType: 'DIRECT_ORDER',
  status: 'ACTIVE',
  category: null,
  brand: null,
  images: [],
  models3D: [],
}

function createUserContext(user: AuthenticatedUser | null): UserContextValue {
  return {
    user,
    profile: emptyProfile,
    isAuthLoading: false,
    isSigningIn: false,
    signInWithGoogle: vi.fn(),
    updateProfile: vi.fn(),
    signOut: vi.fn(),
  }
}

function CartControls({
  onSignIn,
  onSignOut,
}: {
  onSignIn: () => void
  onSignOut: () => void
}) {
  const { addItem, itemCount, moveGuestCartToAccount, startGuestCart } = useCart()

  return (
    <>
      <output aria-label="Số lượng giỏ hàng">{itemCount}</output>
      <button type="button" onClick={() => addItem(product, 2)}>
        Thêm giỏ guest
      </button>
      <button type="button" onClick={() => addItem({ ...product, availableStock: 0 }, 1)}>
        Thêm sản phẩm đã hết hàng
      </button>
      <button type="button" onClick={() => addItem({ ...product, availableStock: 1 }, 4)}>
        Thêm sản phẩm chỉ còn một
      </button>
      <button
        type="button"
        onClick={() => {
          moveGuestCartToAccount(customer.id)
          onSignIn()
        }}
      >
        Đăng nhập thử nghiệm
      </button>
      <button
        type="button"
        onClick={() => {
          startGuestCart()
          onSignOut()
        }}
      >
        Đăng xuất thử nghiệm
      </button>
    </>
  )
}

function SessionHarness() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null)

  return (
    <UserContext.Provider value={createUserContext(user)}>
      <CartProvider>
        <CartControls
          onSignIn={() => setUser(customer)}
          onSignOut={() => setUser(null)}
        />
      </CartProvider>
    </UserContext.Provider>
  )
}

function readQuantity(storageKey: string) {
  const storedCart = window.localStorage.getItem(storageKey)
  if (!storedCart) return 0

  return (JSON.parse(storedCart) as Array<{ quantity: number }>)
    .reduce((total, item) => total + item.quantity, 0)
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.localStorage.clear()
})

describe('cart session ownership', () => {
  it('honors available inventory even when the physical count is larger', async () => {
    render(<SessionHarness />)
    fireEvent.click(screen.getByRole('button', { name: 'Thêm sản phẩm đã hết hàng' }))
    expect(screen.getByLabelText('Số lượng giỏ hàng').textContent).toBe('0')
    fireEvent.click(screen.getByRole('button', { name: 'Thêm sản phẩm chỉ còn một' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thêm sản phẩm chỉ còn một' }))
    await waitFor(() => { expect(readQuantity(GUEST_CART_STORAGE_KEY)).toBe(1) })
  })

  it('starts a new guest with an empty cart and removes the legacy shared cart', async () => {
    window.localStorage.setItem(
      LEGACY_CART_STORAGE_KEY,
      JSON.stringify([{ product, quantity: 2 }]),
    )

    render(<SessionHarness />)

    expect(screen.getByLabelText('Số lượng giỏ hàng').textContent).toBe('0')

    await waitFor(() => {
      expect(window.localStorage.getItem(LEGACY_CART_STORAGE_KEY)).toBeNull()
    })
    expect(window.localStorage.getItem(GUEST_CART_STORAGE_KEY)).toBeNull()
  })

  it('moves a guest cart into the account cart on login and restores an empty guest cart on logout', async () => {
    window.localStorage.setItem(
      ACCOUNT_CART_STORAGE_KEY,
      JSON.stringify([{ product, quantity: 1 }]),
    )

    render(<SessionHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Thêm giỏ guest' }))
    await waitFor(() => {
      expect(readQuantity(GUEST_CART_STORAGE_KEY)).toBe(2)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập thử nghiệm' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng giỏ hàng').textContent).toBe('3')
    })
    expect(window.localStorage.getItem(GUEST_CART_STORAGE_KEY)).toBeNull()
    expect(readQuantity(ACCOUNT_CART_STORAGE_KEY)).toBe(3)

    fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất thử nghiệm' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng giỏ hàng').textContent).toBe('0')
    })
    expect(window.localStorage.getItem(GUEST_CART_STORAGE_KEY)).toBeNull()
    expect(readQuantity(ACCOUNT_CART_STORAGE_KEY)).toBe(3)
  })
})
