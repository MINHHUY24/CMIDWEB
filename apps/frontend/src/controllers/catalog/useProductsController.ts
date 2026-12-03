/*
 * Vai trò: Tải danh sách catalogue; gom trạng thái tải, lỗi và tải lại.
 */
/* Các hook React phục vụ việc tải và cập nhật danh sách catalogue. */
import { useCallback, useEffect, useRef, useState } from "react";
/* Service lấy danh sách và model mô tả từng sản phẩm. */
import { getProducts } from "../../services/product.service";
import type { Product } from "../../models/product";

/* Dữ liệu và hành động mà các View catalogue có thể sử dụng. */
interface UseProductsResult {
  products: Product[];
  isLoading: boolean;
  errorMessage: string | null;
  retry: () => void;
  removeProduct: (productId: number) => void;
  upsertProduct: (product: Product) => void;
}

/* Tuỳ chọn tránh tải model 3D khi View không cần tới dữ liệu nặng này. */
interface UseProductsOptions {
  includeModels?: boolean;
  enabled?: boolean;
}

interface ProductMutation {
  revision: number;
  product: Product | null;
}

/* Controller dùng chung cho catalogue, trang chủ và khu vực quản trị. */
export function useProductsController({
  includeModels = false,
  enabled = true,
}: UseProductsOptions = {}): UseProductsResult {
  /* State cho danh sách, trạng thái xử lý, lỗi và tín hiệu tải lại. */
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const mutationRevision = useRef(0);
  const productMutations = useRef(new Map<number, ProductMutation>());

  /* Tải lại danh sách khi View thay đổi tuỳ chọn hoặc gọi `retry`. */
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let isCurrentRequest = true;
    const revisionAtStart = mutationRevision.current;

    /* Đưa lời gọi service vào hàm async để xử lý loading/lỗi rõ ràng. */
    async function loadProducts() {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        const response = await getProducts({ includeModels, signal: controller.signal });

        if (isCurrentRequest) {
          const pending = [...productMutations.current.entries()].filter(
            ([, mutation]) => mutation.revision > revisionAtStart,
          );
          const overrides = new Map(
            pending.map(([id, mutation]) => [id, mutation.product]),
          );
          const updated = response.flatMap((product) => {
            if (!overrides.has(product.id)) return [product];
            const replacement = overrides.get(product.id);
            overrides.delete(product.id);
            return replacement ? [replacement] : [];
          });
          const newlySavedProducts = Array.from(overrides.values()).filter(
            (product): product is Product => product !== null,
          );
          setProducts([...newlySavedProducts, ...updated]);
          for (const [id, mutation] of productMutations.current) {
            if (mutation.revision <= revisionAtStart) {
              productMutations.current.delete(id);
            }
          }
        }
      } catch (error: unknown) {
        if (isCurrentRequest) {
          if (mutationRevision.current === revisionAtStart) setProducts([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Không thể tải danh sách sản phẩm.",
          );
        }
      } finally {
        if (isCurrentRequest) {
          setIsLoading(false);
        }
      }
    }

    void loadProducts();

    return () => {
      isCurrentRequest = false;
      controller.abort();
    };
  }, [enabled, includeModels, reloadKey]);

  /* Cho View thử tải lại mà không cần biết chi tiết API. */
  const retry = useCallback(() => {
    setReloadKey((currentKey) => currentKey + 1);
  }, []);

  /* Loại sản phẩm vừa xoá khỏi state cục bộ để giao diện phản hồi ngay. */
  const removeProduct = useCallback((productId: number) => {
    productMutations.current.set(productId, {
      revision: ++mutationRevision.current,
      product: null,
    });
    setProducts((currentProducts) =>
      currentProducts.filter((product) => product.id !== productId),
    );
  }, []);

  const upsertProduct = useCallback((product: Product) => {
    productMutations.current.set(product.id, {
      revision: ++mutationRevision.current,
      product,
    });
    setProducts((current) =>
      current.some((item) => item.id === product.id)
        ? current.map((item) => (item.id === product.id ? product : item))
        : [product, ...current],
    );
  }, []);

  /* Public API duy nhất của Controller dành cho View. */
  return { products, isLoading, errorMessage, retry, removeProduct, upsertProduct };
}
