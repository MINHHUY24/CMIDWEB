/*
 * Vai trò: Catalogue: dùng controller sản phẩm, lọc, sort, phân trang và responsive mobile.
 */
import {
  CaretLeftIcon,
  CaretRightIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { routeBanners } from "../../models/assets/banner-images";
import { BannerImage } from "../components/common/BannerImage";
import { StatusPanel } from "../components/common/KhunTranThai";
import {
  ProductCatalogFilters,
  type ProductFilterOption,
} from "../components/product/BoLocSanPham";
import { ProductCard } from "../components/product/TheSanPham";
import { CatalogSortDropdown } from "../components/product/CatalogSortDropdown";
import { useProductsController as useProducts } from "../../controllers/catalog/useProductsController";
import type { Product } from "../../models/product";
import { getEffectiveProductStatus } from "../../models/product-availability";
import { useLanguage } from "../../controllers/state/NgonNguContext";
import {
  DESKTOP_CATALOG_MEDIA_QUERY,
  getCatalogPaginationItems,
  getCatalogProductsPerPage,
} from "../utils/catalogPagination";

type SortOrder = "newest" | "price-asc" | "price-desc";

const CATALOG_SKELETON_CARD_COUNT = 8;

function useCatalogProductsPerPage() {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia
        ? window.matchMedia(DESKTOP_CATALOG_MEDIA_QUERY).matches
        : window.innerWidth >= 1025,
  );

  useEffect(() => {
    if (!window.matchMedia) return undefined;

    const mediaQuery = window.matchMedia(DESKTOP_CATALOG_MEDIA_QUERY);
    const syncViewport = () => setIsDesktop(mediaQuery.matches);
    syncViewport();
    mediaQuery.addEventListener("change", syncViewport);

    return () => mediaQuery.removeEventListener("change", syncViewport);
  }, []);

  return getCatalogProductsPerPage(isDesktop);
}

function getProductPrice(product: Product): number {
  const price = Number(product.price);
  return Number.isFinite(price) ? price : 0;
}

function getCatalogAvailability(product: Product) {
  const status = getEffectiveProductStatus(product);
  return status === "ACTIVE" ? "AVAILABLE" : status === "OUT_OF_STOCK" ? status : "ORDER";
}

function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((currentValue) => currentValue !== value)
    : [...values, value];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}

function createFilterOptions(
  products: Product[],
  getOption: (
    product: Product,
  ) => { id: string; label: string; slug?: string } | null,
): ProductFilterOption[] {
  const options = new Map<string, ProductFilterOption>();

  products.forEach((product) => {
    const option = getOption(product);

    if (!option) {
      return;
    }

    const currentOption = options.get(option.id);
    options.set(option.id, {
      ...option,
      count: (currentOption?.count ?? 0) + 1,
    });
  });

  return Array.from(options.values()).sort((firstOption, secondOption) =>
    firstOption.label.localeCompare(secondOption.label, "vi"),
  );
}

function ProductCatalogLoadingSkeleton({ label }: { label: string }) {
  return (
    <section
      className="catalog-loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>

      <aside className="catalog-loading__filters" aria-hidden="true">
        <div className="catalog-loading__filter">
          <span className="catalog-skeleton catalog-skeleton--filter-title" />
          <span className="catalog-skeleton catalog-skeleton--filter-line" />
          <span className="catalog-skeleton catalog-skeleton--filter-line catalog-skeleton--short" />
          <span className="catalog-skeleton catalog-skeleton--filter-line catalog-skeleton--medium" />
        </div>
        <div className="catalog-loading__filter">
          <span className="catalog-skeleton catalog-skeleton--filter-title" />
          <span className="catalog-skeleton catalog-skeleton--search" />
          <span className="catalog-skeleton catalog-skeleton--filter-line catalog-skeleton--medium" />
          <span className="catalog-skeleton catalog-skeleton--filter-line catalog-skeleton--short" />
        </div>
        <div className="catalog-loading__filter catalog-loading__filter--compact">
          <span className="catalog-skeleton catalog-skeleton--filter-title" />
          <span className="catalog-skeleton catalog-skeleton--range" />
        </div>
      </aside>

      <section className="catalog-loading__results" aria-hidden="true">
        <div className="catalog-loading__grid">
          {Array.from({ length: CATALOG_SKELETON_CARD_COUNT }, (_, index) => (
            <article className="catalog-skeleton-card" key={index}>
              <div className="catalog-skeleton catalog-skeleton-card__media" />
              <div className="catalog-skeleton-card__body">
                <span className="catalog-skeleton catalog-skeleton--eyebrow" />
                <span className="catalog-skeleton catalog-skeleton--title" />
                <span className="catalog-skeleton catalog-skeleton--title catalog-skeleton--short" />
                <span className="catalog-skeleton catalog-skeleton--metadata" />
                <div className="catalog-skeleton-card__price-row">
                  <span className="catalog-skeleton catalog-skeleton--price" />
                  <span className="catalog-skeleton catalog-skeleton--availability" />
                </div>
                <span className="catalog-skeleton catalog-skeleton--action" />
              </div>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}

export function TrangSanPhamPage() {
  const { products, isLoading, errorMessage, retry } = useProducts();
  const { content } = useLanguage();
  const [searchParams] = useSearchParams();
  const productsPerPage = useCatalogProductsPerPage();
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [hasChangedCategoryFilter, setHasChangedCategoryFilter] =
    useState(false);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedSaleTypes, setSelectedSaleTypes] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [brandSearch, setBrandSearch] = useState("");
  const [only3D, setOnly3D] = useState(false);
  const [priceRange, setPriceRange] = useState<{
    from: number | null;
    to: number | null;
  }>({
    from: null,
    to: null,
  });
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [currentPage, setCurrentPage] = useState(1);
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const categoryOptions = useMemo(
    () =>
      createFilterOptions(products, (product) =>
        product.category
          ? {
              id: String(product.category.id),
              label: product.category.name,
              slug: product.category.slug,
            }
          : null,
      ),
    [products],
  );
  const requestedCategorySlug = searchParams.get("category");
  const requestedCategoryId = useMemo(
    () =>
      categoryOptions.find(
        (category) => category.slug === requestedCategorySlug,
      )?.id,
    [categoryOptions, requestedCategorySlug],
  );
  const isUsingRequestedCategory =
    Boolean(requestedCategorySlug) && !hasChangedCategoryFilter;
  const activeSelectedCategories = useMemo(
    () =>
      isUsingRequestedCategory
        ? requestedCategoryId
          ? [requestedCategoryId]
          : []
        : selectedCategories,
    [isUsingRequestedCategory, requestedCategoryId, selectedCategories],
  );
  const brandOptions = useMemo(
    () =>
      createFilterOptions(products, (product) =>
        product.brand
          ? { id: String(product.brand.id), label: product.brand.name }
          : null,
      ),
    [products],
  );
  const visibleBrandOptions = useMemo(() => {
    const normalizedSearch = brandSearch.trim().toLocaleLowerCase("vi");

    return normalizedSearch
      ? brandOptions.filter((brand) =>
          brand.label.toLocaleLowerCase("vi").includes(normalizedSearch),
        )
      : brandOptions;
  }, [brandOptions, brandSearch]);
  const statusOptions = useMemo<ProductFilterOption[]>(
    () => [
      {
        id: "AVAILABLE",
        label: content.product.inStock,
        count: products.filter((product) => getCatalogAvailability(product) === "AVAILABLE").length,
      },
      {
        id: "ORDER",
        label: content.product.madeToOrder,
        count: products.filter((product) => getCatalogAvailability(product) === "ORDER").length,
      },
      {
        id: "OUT_OF_STOCK",
        label: content.product.outOfStock,
        count: products.filter((product) => getCatalogAvailability(product) === "OUT_OF_STOCK").length,
      },
    ],
    [
      content.product.inStock,
      content.product.madeToOrder,
      content.product.outOfStock,
      products,
    ],
  );
  const priceBounds = useMemo(() => {
    const prices = products.map(getProductPrice).filter((price) => price > 0);

    return {
      min: prices.length > 0 ? Math.min(...prices) : 0,
      max: prices.length > 0 ? Math.max(...prices) : 0,
    };
  }, [products]);
  const priceFrom = priceRange.from ?? priceBounds.min;
  const priceTo = priceRange.to ?? priceBounds.max;
  const filteredProducts = useMemo(
    () =>
      products.filter((product) => {
        const productPrice = getProductPrice(product);
        const categoryMatches = isUsingRequestedCategory
          ? Boolean(
              requestedCategoryId &&
              product.category &&
              String(product.category.id) === requestedCategoryId,
            )
          : activeSelectedCategories.length === 0 ||
            (product.category &&
              activeSelectedCategories.includes(String(product.category.id)));
        const brandMatches =
          selectedBrands.length === 0 ||
          (product.brand && selectedBrands.includes(String(product.brand.id)));
        const saleTypeMatches =
          selectedSaleTypes.length === 0 ||
          selectedSaleTypes.includes(product.saleType);
        const statusMatches =
          selectedStatuses.length === 0 ||
          selectedStatuses.includes(getCatalogAvailability(product));
        const modelMatches =
          !only3D ||
          product.has3DModel ||
          product.models3D.some(
            (model) => model.isActive && Boolean(model.modelUrl),
          );

        return (
          categoryMatches &&
          brandMatches &&
          saleTypeMatches &&
          statusMatches &&
          modelMatches &&
          productPrice >= priceFrom &&
          productPrice <= priceTo
        );
      }),
    [
      only3D,
      priceFrom,
      priceTo,
      products,
      selectedBrands,
      selectedSaleTypes,
      selectedStatuses,
      activeSelectedCategories,
      isUsingRequestedCategory,
      requestedCategoryId,
    ],
  );
  const sortedProducts = useMemo(
    () => [...filteredProducts].sort((firstProduct, secondProduct) => {
      const firstOutOfStock = getEffectiveProductStatus(firstProduct) === "OUT_OF_STOCK";
      const secondOutOfStock = getEffectiveProductStatus(secondProduct) === "OUT_OF_STOCK";
      if (firstOutOfStock !== secondOutOfStock) return firstOutOfStock ? 1 : -1;

      if (sortOrder === "price-asc") {
        return getProductPrice(firstProduct) - getProductPrice(secondProduct);
      }
      if (sortOrder === "price-desc") {
        return getProductPrice(secondProduct) - getProductPrice(firstProduct);
      }
      return secondProduct.id - firstProduct.id;
    }),
    [filteredProducts, sortOrder],
  );
  const totalPages = Math.max(
    1,
    Math.ceil(sortedProducts.length / productsPerPage),
  );
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const displayedProducts = sortedProducts.slice(
    (safeCurrentPage - 1) * productsPerPage,
    safeCurrentPage * productsPerPage,
  );
  const paginationItems = useMemo(
    () => getCatalogPaginationItems(totalPages, safeCurrentPage),
    [safeCurrentPage, totalPages],
  );
  const activeFilterCount =
    activeSelectedCategories.length +
    selectedBrands.length +
    selectedSaleTypes.length +
    selectedStatuses.length +
    Number(only3D) +
    Number(priceFrom !== priceBounds.min || priceTo !== priceBounds.max);
  const closeMobileFilters = useCallback(() => setIsFilterOpen(false), []);

  function resetFilters() {
    setSelectedCategories([]);
    setHasChangedCategoryFilter(true);
    setSelectedBrands([]);
    setSelectedSaleTypes([]);
    setSelectedStatuses([]);
    setBrandSearch("");
    setOnly3D(false);
    setPriceRange({ from: null, to: null });
    setCurrentPage(1);
  }

  function setPriceFrom(nextValue: number) {
    setPriceRange((currentRange) => ({
      ...currentRange,
      from: clamp(nextValue, priceBounds.min, priceTo),
    }));
    setCurrentPage(1);
  }

  function setPriceTo(nextValue: number) {
    setPriceRange((currentRange) => ({
      ...currentRange,
      to: clamp(nextValue, priceFrom, priceBounds.max),
    }));
    setCurrentPage(1);
  }

  return (
    <main className="trang-san-pham">
      <section
        className="catalog-hero"
        aria-labelledby="catalog-page-title"
      >
        <BannerImage name={routeBanners["/products"]} />
        <div className="catalog-hero__overlay" />
        <div className="catalog-hero__content">
          <div className="catalog-hero__glass">
            <h1 id="catalog-page-title">{content.common.products}</h1>
            <span>{content.product.catalogDescription}</span>
          </div>
        </div>
      </section>

      <div className="catalog-shell">
        <div className="catalog-toolbar">
          <nav className="catalog-breadcrumb" aria-label="Breadcrumb">
            <Link to="/">{content.common.home}</Link>
            <CaretRightIcon size={14} aria-hidden="true" />
            <span>{content.common.products}</span>
          </nav>
          {!isLoading && !errorMessage ? (
            <div className="catalog-toolbar__controls">
              <CatalogSortDropdown
                label={content.product.sortNewest}
                value={sortOrder}
                options={[
                  { value: "newest", label: content.product.sortNewest },
                  { value: "price-asc", label: content.product.sortPriceAsc },
                  { value: "price-desc", label: content.product.sortPriceDesc },
                ]}
                onChange={(value) => {
                  setSortOrder(value as SortOrder);
                  setCurrentPage(1);
                }}
              />
              <button
                className="catalog-filters__mobile-trigger"
                type="button"
                aria-controls="catalog-product-filters"
                aria-expanded={isFilterOpen}
                onClick={() => setIsFilterOpen(true)}
              >
                <SlidersHorizontalIcon
                  size={18}
                  weight="bold"
                  aria-hidden="true"
                />
                <span>{content.product.filter.mobileLabel}</span>
                {activeFilterCount > 0 ? (
                  <small>{activeFilterCount}</small>
                ) : null}
              </button>
            </div>
          ) : null}
        </div>

        {isLoading ? (
          <ProductCatalogLoadingSkeleton label={content.product.loading} />
        ) : null}

        {!isLoading && errorMessage ? (
          <StatusPanel title={content.product.loadFailed} tone="error">
            <p>{errorMessage}</p>
            <button
              className="button button--small"
              type="button"
              onClick={retry}
            >
              {content.common.retry}
            </button>
          </StatusPanel>
        ) : null}

        {!isLoading && !errorMessage ? (
          <div className="catalog-layout">
            <ProductCatalogFilters
              isMobileOpen={isFilterOpen}
              onMobileClose={closeMobileFilters}
              categories={categoryOptions}
              brands={visibleBrandOptions}
              statuses={statusOptions}
              selectedCategories={activeSelectedCategories}
              selectedBrands={selectedBrands}
              selectedSaleTypes={selectedSaleTypes}
              selectedStatuses={selectedStatuses}
              brandSearch={brandSearch}
              only3D={only3D}
              minPrice={priceBounds.min}
              maxPrice={priceBounds.max}
              priceFrom={priceFrom}
              priceTo={priceTo}
              onToggleCategory={(id) => {
                setHasChangedCategoryFilter(true);
                setSelectedCategories((currentCategories) =>
                  toggleValue(currentCategories, id),
                );
                setCurrentPage(1);
              }}
              onToggleBrand={(id) => {
                setSelectedBrands((currentBrands) =>
                  toggleValue(currentBrands, id),
                );
                setCurrentPage(1);
              }}
              onToggleSaleType={(id) => {
                setSelectedSaleTypes((currentSaleTypes) =>
                  toggleValue(currentSaleTypes, id),
                );
                setCurrentPage(1);
              }}
              onToggleStatus={(id) => {
                setSelectedStatuses((currentStatuses) =>
                  toggleValue(currentStatuses, id),
                );
                setCurrentPage(1);
              }}
              onBrandSearchChange={(value) => {
                setBrandSearch(value);
                setCurrentPage(1);
              }}
              onOnly3DChange={(value) => {
                setOnly3D(value);
                setCurrentPage(1);
              }}
              onPriceFromChange={setPriceFrom}
              onPriceToChange={setPriceTo}
              onReset={resetFilters}
            />

            <section
              className="catalog-results"
              aria-label={content.common.products}
            >
              {displayedProducts.length > 0 ? (
                <div className="product-grid">
                  {displayedProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
              ) : (
                <StatusPanel title={content.product.noResults}>
                  <p>{content.product.noResultsDescription}</p>
                  <button
                    className="button button--small button--gold"
                    type="button"
                    onClick={resetFilters}
                  >
                    {content.product.clearFilters}
                  </button>
                </StatusPanel>
              )}

              {displayedProducts.length > 0 ? (
                <nav
                  className="catalog-pagination"
                  aria-label="Product pagination"
                >
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={safeCurrentPage === 1}
                    onClick={() => setCurrentPage(safeCurrentPage - 1)}
                  >
                    <CaretLeftIcon size={18} aria-hidden="true" />
                  </button>
                  {paginationItems.map((item, index) =>
                    item === "ellipsis" ? (
                      <span
                        className="catalog-pagination__ellipsis"
                        aria-hidden="true"
                        key={`ellipsis-${index}`}
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className={
                          item === safeCurrentPage
                            ? "catalog-pagination__current"
                            : undefined
                        }
                        aria-current={
                          item === safeCurrentPage ? "page" : undefined
                        }
                        aria-label={`Page ${item}`}
                        onClick={() => setCurrentPage(item)}
                      >
                        {item}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={safeCurrentPage === totalPages}
                    onClick={() => setCurrentPage(safeCurrentPage + 1)}
                  >
                    <CaretRightIcon size={18} aria-hidden="true" />
                  </button>
                </nav>
              ) : null}
            </section>
          </div>
        ) : null}

        {/* <section
          className="catalog-partners"
          aria-label="Đối tác thương hiệu hàng đầu"
        >
          <div className="catalog-partners__heading">
            <span aria-hidden="true">◇</span>
            <p>Đối tác thương hiệu hàng đầu</p>
          </div>
          <div className="catalog-partners__list">
            {partnerBrands.map((brand) => (
              <span key={brand}>{brand}</span>
            ))}
          </div>
          <CaretRightIcon
            className="catalog-partners__next"
            size={18}
            aria-hidden="true"
          />
        </section> */}
      </div>
    </main>
  );
}
