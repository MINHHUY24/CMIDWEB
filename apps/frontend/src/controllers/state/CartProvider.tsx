/*
 * Vai trò: Quản lý giỏ hàng, đồng bộ localStorage, thêm/xóa/cập nhật số lượng và toast giỏ hàng.
 */
/* Hook React quản lý giỏ hàng, callback ổn định và Context value. */
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
/* Model sản phẩm và hàm tính giá bán đã chuẩn hoá. */
import type { Product } from "../../models/product";
import { getProductPrice } from "../../models/order";
import { availableUnits } from "../../models/product-availability";
import { getProductById } from "../../services/product.service";
import { ApiError } from "../../services/api";
import {
  CartContext,
  type CartContextValue,
  type CartItem,
} from "./GioHangContext";
import { UserContext } from "./NguoiDungContext";

/* Giỏ guest và giỏ từng tài khoản được tách riêng để không lẫn dữ liệu. */
const LEGACY_CART_STORAGE_KEY = "cmid-cart";
const GUEST_CART_STORAGE_KEY = "cmid-cart:guest";
const ACCOUNT_CART_STORAGE_PREFIX = "cmid-cart:account:";

function getAccountCartStorageKey(customerId: string) {
  return `${ACCOUNT_CART_STORAGE_PREFIX}${encodeURIComponent(customerId)}`;
}

/* Đọc và kiểm tra dữ liệu đã lưu; dữ liệu hỏng luôn được thay bằng giỏ rỗng. */
function readStoredCart(storageKey: string): CartItem[] {
  try {
    const storedCart = window.localStorage.getItem(storageKey);

    if (!storedCart) {
      return [];
    }

    const parsedCart: unknown = JSON.parse(storedCart);

    if (!Array.isArray(parsedCart)) {
      return [];
    }

    return parsedCart.filter(
      (item): item is CartItem =>
        typeof item === "object" &&
        item !== null &&
        "product" in item &&
        "quantity" in item &&
        typeof item.quantity === "number" &&
        Number.isSafeInteger(item.quantity) &&
        item.quantity > 0,
    );
  } catch {
    return [];
  }
}

function persistCart(storageKey: string, items: CartItem[]) {
  if (items.length === 0) {
    window.localStorage.removeItem(storageKey);
    return;
  }

  window.localStorage.setItem(storageKey, JSON.stringify(items));
}

/* Gộp guest cart với cart cũ của tài khoản, cộng số lượng nếu trùng sản phẩm. */
function mergeCartItems(
  accountItems: CartItem[],
  guestItems: CartItem[],
): CartItem[] {
  const mergedItems = accountItems.map((item) => ({ ...item }));

  for (const guestItem of guestItems) {
    const matchingItem = mergedItems.find(
      (item) => item.product.id === guestItem.product.id,
    );

    if (matchingItem) {
      matchingItem.quantity += guestItem.quantity;
    } else {
      mergedItems.push({ ...guestItem });
    }
  }

  return mergedItems;
}

/* Provider cung cấp giỏ hàng và các thao tác cập nhật cho tất cả View con. */
export function CartProvider({ children }: { children: ReactNode }) {
  const customerSession = useContext(UserContext);
  /* State dòng hàng và tên sản phẩm dùng để hiển thị toast thêm vào giỏ. */
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartStorageKey, setCartStorageKey] = useState<string | null>(null);
  const [cartToastProductName, setCartToastProductName] = useState<
    string | null
  >(null);
  const activeCartStorageKeyRef = useRef<string | null>(null);
  const itemsRef = useRef<CartItem[]>([]);

  const replaceCartItems = useCallback((nextItems: CartItem[]) => {
    itemsRef.current = nextItems;
    setItems(nextItems);
  }, []);

  const updateCartItems = useCallback(
    (updater: (currentItems: CartItem[]) => CartItem[]) => {
      setItems((currentItems) => {
        const nextItems = updater(currentItems);
        itemsRef.current = nextItems;
        return nextItems;
      });
    },
    [],
  );

  const activateCart = useCallback(
    (storageKey: string, nextItems: CartItem[]) => {
      activeCartStorageKeyRef.current = storageKey;
      setCartStorageKey(storageKey);
      replaceCartItems(nextItems);
      setCartToastProductName(null);
    },
    [replaceCartItems],
  );

  /* Làm trống giỏ hiện hành, thường dùng sau khi đơn hàng được tạo thành công. */
  const clearCart = useCallback(() => {
    updateCartItems(() => []);
    setCartToastProductName(null);
  }, [updateCartItems]);

  /* Kết thúc phiên tài khoản: guest trở lại rỗng nhưng giữ nguyên cart của tài khoản. */
  const startGuestCart = useCallback(() => {
    window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    activateCart(GUEST_CART_STORAGE_KEY, []);
  }, [activateCart]);

  /* Chuyển giỏ guest sang đúng tài khoản ngay trước khi điều hướng checkout. */
  const moveGuestCartToAccount = useCallback(
    (customerId: string) => {
      const normalizedCustomerId = customerId.trim();
      if (!normalizedCustomerId) return;

      const accountStorageKey = getAccountCartStorageKey(normalizedCustomerId);
      const guestItems =
        activeCartStorageKeyRef.current === GUEST_CART_STORAGE_KEY
          ? itemsRef.current
          : readStoredCart(GUEST_CART_STORAGE_KEY);
      const mergedItems = mergeCartItems(
        readStoredCart(accountStorageKey),
        guestItems,
      );

      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
      persistCart(accountStorageKey, mergedItems);
      activateCart(accountStorageKey, mergedItems);
    },
    [activateCart],
  );

  /* Loại dữ liệu giỏ dùng chung từ bản cũ để guest mới luôn bắt đầu rỗng. */
  useEffect(() => {
    window.localStorage.removeItem(LEGACY_CART_STORAGE_KEY);
  }, []);

  /* Chọn giỏ theo phiên: guest tạm thời hoặc giỏ riêng của tài khoản. */
  useEffect(() => {
    if (customerSession?.isAuthLoading) return;

    const customerId = customerSession?.user?.id ?? null;
    const nextStorageKey = customerId
      ? getAccountCartStorageKey(customerId)
      : GUEST_CART_STORAGE_KEY;
    const previousStorageKey = activeCartStorageKeyRef.current;

    if (previousStorageKey === nextStorageKey) return;

    if (customerId && previousStorageKey === GUEST_CART_STORAGE_KEY) {
      moveGuestCartToAccount(customerId);
      return;
    }

    if (!customerId && previousStorageKey !== null) {
      /* Logout không xoá giỏ tài khoản; chỉ khởi tạo guest cart rỗng. */
      startGuestCart();
      return;
    }

    activateCart(nextStorageKey, readStoredCart(nextStorageKey));
  }, [
    activateCart,
    customerSession?.isAuthLoading,
    customerSession?.user?.id,
    moveGuestCartToAccount,
    startGuestCart,
  ]);

  /* Lưu lại giỏ hiện hành sau khi đã xác định guest hay tài khoản sở hữu nó. */
  useEffect(() => {
    if (!cartStorageKey) return;

    persistCart(cartStorageKey, items);
  }, [cartStorageKey, items]);

  /* Thêm sản phẩm mới hoặc cộng dồn số lượng nếu nó đã có trong giỏ. */
  const addItem = useCallback((product: Product, quantity = 1) => {
    const available = availableUnits(product);
    if (!available) return;
    const safeQuantity = Math.min(available, Math.max(1, Math.floor(quantity)));

    updateCartItems((currentItems) => {
      const currentItem = currentItems.find(
        (item) => item.product.id === product.id,
      );

      if (!currentItem) {
        return [...currentItems, { product, quantity: safeQuantity }];
      }

      return currentItems.map((item) =>
        item.product.id === product.id
          ? { product, quantity: Math.min(available, item.quantity + safeQuantity) }
          : item,
      );
    });
    setCartToastProductName(product.name);
  }, [updateCartItems]);

  /* Đóng toast sau khi View đã thông báo sản phẩm vừa được thêm. */
  const dismissCartToast = useCallback(() => {
    setCartToastProductName(null);
  }, []);

  /* Cập nhật số lượng; số lượng không dương đồng nghĩa xoá dòng hàng đó. */
  const updateQuantity = useCallback((productId: number, quantity: number) => {
    updateCartItems((currentItems) =>
      currentItems.flatMap((item) => {
        if (item.product.id !== productId) {
          return [item];
        }

        const adjusted = Math.min(availableUnits(item.product), Math.floor(quantity));
        return adjusted > 0
          ? [{ ...item, quantity: adjusted }]
          : [];
      }),
    );
  }, [updateCartItems]);

  const refreshAvailability = useCallback(async () => {
    const key = activeCartStorageKeyRef.current;
    const snapshot = itemsRef.current;
    const latest = new Map(await Promise.all(snapshot.map(async ({ product }) => {
      try {
        return [product.id, await getProductById(product.id)] as const;
      } catch (error) {
        const refreshed = error instanceof ApiError && error.status === 404
          ? { ...product, availableStock: 0 } : product;
        return [product.id, refreshed] as const;
      }
    })));
    if (activeCartStorageKeyRef.current !== key || !latest.size) return;
    updateCartItems(current => current.map(item => ({
      ...item, product: latest.get(item.product.id) ?? item.product,
    })));
  }, [updateCartItems]);

  /* Xoá một sản phẩm cụ thể khỏi giỏ. */
  const removeItem = useCallback((productId: number) => {
    updateCartItems((currentItems) =>
      currentItems.filter((item) => item.product.id !== productId),
    );
  }, [updateCartItems]);

  /* Tính tổng số lượng/tạm tính và memo hoá Context value để giảm render lại. */
  const value = useMemo<CartContextValue>(
    () => ({
      items,
      itemCount: items.reduce((total, item) => total + item.quantity, 0),
      subtotal: items.reduce(
        (total, item) =>
          total + getProductPrice(item.product.price) * item.quantity,
        0,
      ),
      cartToastProductName,
      addItem,
      dismissCartToast,
      updateQuantity,
      removeItem,
      clearCart,
      refreshAvailability,
      startGuestCart,
      moveGuestCartToAccount,
    }),
    [
      addItem,
      cartToastProductName,
      clearCart,
      dismissCartToast,
      items,
      moveGuestCartToAccount,
      removeItem,
      refreshAvailability,
      startGuestCart,
      updateQuantity,
    ],
  );

  /* Phân phối giỏ hàng cho mọi component phía dưới Provider. */
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
