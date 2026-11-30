/*
 * Vai trò: Các View thương mại Admin: dashboard, danh sách sản phẩm, đơn hàng, báo cáo và chi tiết đơn.
 */
import {
  ArrowRightIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChartBarIcon,
  CheckCircleIcon,
  ClockIcon,
  DownloadSimpleIcon,
  EyeIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  PencilSimpleIcon,
  PlusIcon,
  ShoppingCartSimpleIcon,
  TrashIcon,
  TrendUpIcon,
  UsersThreeIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { KhungXuong } from "../../components/common/KhungXuong";
import type { Product, ProductStatus, SaleType } from "../../../models/product";
import { formatCurrency } from "../../utils/formatCurrency";
import {
  AdminBangKhungXuong,
  AdminChiSoKhungXuong,
  AdminModalPortal,
  AdminPageHeading,
  AdminPanel,
  AdminSelect,
  AdminStatus,
} from "./ThanhPhanCoBanQuanTri";
import type { AdminDatabase, AdminOrder } from "./CoSoDuLieuQuanTri";
import type { AdminView } from "./DieuHuongQuanTri";

type OrderFilter = "ALL" | AdminOrder["status"];
type PaymentFilter = "ALL" | AdminOrder["paymentStatus"];
export type ProductStatusFilter = "ALL" | ProductStatus;
export type ProductSaleFilter = "ALL" | SaleType;
type ReportPeriod = "30" | "90" | "365" | "ALL";
type RevenueChartGrouping = "day" | "month" | "year";

const orderStatuses: AdminOrder["status"][] = [
  "Chờ thanh toán",
  "Thanh toán thất bại",
  "Chờ xác nhận",
  "Đang xử lý",
  "Chờ lấy hàng",
  "Chờ giao hàng",
  "Đang giao",
  "Hoàn thành",
  "Đã hủy",
  "Đã trả hàng",
];

const orderStatusOptions = orderStatuses.map((status) => ({
  value: status,
  label: status,
}));

const paymentStatuses: AdminOrder["paymentStatus"][] = [
  "Chưa thanh toán",
  "Thanh toán thất bại",
  "Đã thanh toán",
  "Hoàn tiền một phần",
  "Đã hoàn tiền",
];

const allowedRefundTransitions: Record<
  AdminOrder["refunds"][number]["status"],
  AdminOrder["refunds"][number]["status"][]
> = {
  "Chờ duyệt": ["Đã duyệt", "Từ chối"],
  "Đã duyệt": ["Đang hoàn tiền", "Từ chối"],
  "Đang hoàn tiền": ["Hoàn tất", "Từ chối"],
  "Hoàn tất": [],
  "Từ chối": [],
};

const productStatusLabels: Record<ProductStatus, string> = {
  ACTIVE: "Đang bán",
  OUT_OF_STOCK: "Hết hàng",
  INACTIVE: "Ngưng bán",
  DRAFT: "Bản nháp",
};

const productStatusOptions = Object.entries(productStatusLabels).map(
  ([value, label]) => ({ value, label }),
);

const saleTypeLabels: Record<SaleType, string> = {
  DIRECT_ORDER: "Mua trực tiếp",
  REQUEST_QUOTE: "Liên hệ báo giá",
};

export interface AdminDashboardViewProps {
  products: Product[];
  database: AdminDatabase;
  isLoading: boolean;
  onNavigate: (view: AdminView) => void;
  onOpenOrder: (orderId: string) => void;
}

export interface AdminProductsListViewProps {
  products: Product[];
  filters: AdminProductListFilters;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  onFiltersChange: (filters: AdminProductListFilters) => void;
  onCreate: () => void;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => Promise<void>;
  onStatusChange: (product: Product, status: ProductStatus) => Promise<void>;
  canChangeStatus: boolean;
}

export interface AdminProductListFilters {
  search: string;
  category: string;
  status: ProductStatusFilter;
  saleType: ProductSaleFilter;
}

export interface AdminOrdersViewProps {
  database: AdminDatabase;
  isLoading: boolean;
  errorMessage: string | null;
  selectedOrderId: string | null;
  onRetry: () => void;
  onCloseOrderDetail: () => void;
  onStatusChange: (
    orderId: string,
    status: AdminOrder["status"],
    note?: string,
  ) => Promise<AdminOrder>;
  onMarkPaid: (orderId: string) => Promise<AdminOrder>;
  onCreateRefund: (
    orderId: string,
    amount: number,
    reason: string,
  ) => Promise<AdminOrder>;
  onRefundStatusChange: (
    refundId: string,
    status: AdminOrder["refunds"][number]["status"],
    proof?: string,
  ) => Promise<AdminOrder>;
}

export interface AdminReportsViewProps {
  products: Product[];
  database: AdminDatabase;
  isLoading: boolean;
}

export function AdminDashboardView({
  products,
  database,
  isLoading,
  onNavigate,
  onOpenOrder,
}: AdminDashboardViewProps) {
  const [dashboardRevenuePeriod, setDashboardRevenuePeriod] = useState<6 | 12>(
    6,
  );

  if (isLoading) {
    return <AdminTongQuanKhungXuong onNavigate={onNavigate} />;
  }

  const paidOrders = database.orders.filter(
    (order) => getRecognizedOrderRevenue(order) > 0,
  );
  const recordedRevenue = sum(paidOrders.map(getRecognizedOrderRevenue));
  const activeProducts = products.filter(
    (product) => product.status === "ACTIVE",
  ).length;
  const pendingOrders = database.orders.filter(
    (order) => order.status === "Chờ xác nhận",
  ).length;
  const monthlyRevenue = getMonthlyRevenue(
    database.orders,
    dashboardRevenuePeriod,
  );

  return (
    <>
      <AdminPageHeading
        title="Xin chào, Admin"
        description="Tổng hợp nhanh hoạt động thương mại và nội dung đang vận hành trên website CMID."
        action={
          <button
            className="admin-button admin-button--primary"
            type="button"
            onClick={() => onNavigate("reports")}
          >
            <ChartBarIcon size={17} /> Xem báo cáo
          </button>
        }
      />

      <div className="admin-kpi-grid">
        <MetricCard
          label="Doanh thu ghi nhận"
          value={formatCurrency(recordedRevenue)}
          helper={`${paidOrders.length} đơn đã thanh toán`}
          icon={<TrendUpIcon size={19} />}
          highlighted
        />
        <MetricCard
          label="Đơn chờ xác nhận"
          value={String(pendingOrders)}
          helper={`${database.orders.length} đơn trong hệ thống`}
          icon={<ShoppingCartSimpleIcon size={19} />}
        />
        <MetricCard
          label="Sản phẩm đang bán"
          value={String(activeProducts)}
          helper={`${products.length} sản phẩm trong catalogue`}
          icon={<PackageIcon size={19} />}
        />
        <MetricCard
          label="Khách hàng"
          value={String(database.customers.length)}
          helper={`${database.customerGroups.length} nhóm khách hàng`}
          icon={<UsersThreeIcon size={19} />}
        />
      </div>

      <div className="admin-dashboard-grid">
        <AdminPanel className="admin-revenue-line-chart-panel">
          <header>
            <h2>Doanh thu {dashboardRevenuePeriod} tháng gần nhất</h2>
            <AdminSelect
              className="admin-inline-select"
              value={String(dashboardRevenuePeriod)}
              onChange={(value) =>
                setDashboardRevenuePeriod(Number(value) as 6 | 12)
              }
              aria-label="Khoảng thời gian doanh thu"
              options={[
                { value: "6", label: "6 tháng gần nhất" },
                { value: "12", label: "12 tháng gần nhất" },
              ]}
            />
          </header>
          <RevenueLineChart data={monthlyRevenue} />
        </AdminPanel>

        <AdminPanel title="Việc cần xử lý" className="admin-panel--tasks">
          <button type="button" onClick={() => onNavigate("orders")}>
            <span>
              <ClockIcon size={18} /> {pendingOrders} đơn đang chờ xác nhận
            </span>
            <ArrowRightIcon size={15} />
          </button>
          <button type="button" onClick={() => onNavigate("returns")}>
            <span>
              <ShoppingCartSimpleIcon size={18} /> {database.returns.length} yêu
              cầu trả hàng
            </span>
            <ArrowRightIcon size={15} />
          </button>
          <button type="button" onClick={() => onNavigate("products")}>
            <span>
              <PackageIcon size={18} /> {countLowStockProducts(products)} sản
              phẩm sắp hết hàng
            </span>
            <ArrowRightIcon size={15} />
          </button>
          <button type="button" onClick={() => onNavigate("inquiries")}>
            <span>
              <UsersThreeIcon size={18} /> Kiểm tra liên hệ và yêu cầu tư vấn
            </span>
            <ArrowRightIcon size={15} />
          </button>
        </AdminPanel>
      </div>

      <div className="admin-dashboard-grid">
        <AdminPanel title="Đơn hàng gần đây" className="admin-table-panel">
          <div className="admin-table-wrap">
            <table className="admin-table admin-table--recent-orders">
              <colgroup>
                <col className="admin-table__column--order-code" />
                <col className="admin-table__column--customer" />
                <col className="admin-table__column--total" />
                <col className="admin-table__column--status" />
              </colgroup>
              <thead>
                <tr>
                  <th className="admin-table__cell--order-code">Mã đơn</th>
                  <th>Khách hàng</th>
                  <th>Tổng giá trị</th>
                  <th className="admin-table__cell--center admin-table__cell--status">
                    Trạng thái
                  </th>
                </tr>
              </thead>
              <tbody>
                {database.orders.slice(0, 5).map((order) => (
                  <tr
                    className="admin-table__row--interactive"
                    key={order.id}
                    tabIndex={0}
                    onClick={() => onOpenOrder(order.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpenOrder(order.id);
                      }
                    }}
                    aria-label={`Xem chi tiết đơn ${order.id}`}
                  >
                    <td className="admin-table__cell--order-code">
                      <strong title={order.id}>{order.id}</strong>
                      <small>{formatDate(order.createdAt)}</small>
                    </td>
                    <td>{order.customer}</td>
                    <td className="admin-table__price">
                      {formatCurrency(order.total)}
                    </td>
                    <td className="admin-table__cell--center admin-table__cell--status">
                      <AdminStatus>{order.status}</AdminStatus>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminPanel>

        <AdminPanel
          title="Sản phẩm cập nhật gần đây"
          className="admin-panel--recent"
        >
          {products.slice(0, 5).map((product) => {
            const image = getProductImage(product);
            return (
              <div className="admin-recent-product" key={product.id}>
                <span className="admin-product-thumb">
                  {image ? (
                    <img src={image} alt="" />
                  ) : (
                    <PackageIcon size={19} />
                  )}
                </span>
                <div>
                  <strong>{product.name}</strong>
                  <span>{product.sku}</span>
                </div>
                <b>{formatCurrency(product.price)}</b>
              </div>
            );
          })}
          {products.length === 0 ? (
            <div className="admin-empty">
              <PackageIcon size={28} />
              <p>Chưa có sản phẩm.</p>
            </div>
          ) : null}
        </AdminPanel>
      </div>

      <AdminPanel title="Nhật ký hoạt động" className="admin-activity">
        {database.activities.slice(0, 6).map((activity) => (
          <div key={activity.id}>
            <CheckCircleIcon size={17} />
            <p>
              <strong>{activity.actor}</strong> {activity.action}
              <span>
                {activity.module} · {formatDateTime(activity.createdAt)}
              </span>
            </p>
          </div>
        ))}
      </AdminPanel>
    </>
  );
}

export function AdminProductsListView({
  products,
  filters,
  isLoading,
  errorMessage,
  onRetry,
  onFiltersChange,
  onCreate,
  onEdit,
  onDelete,
  onStatusChange,
  canChangeStatus,
}: AdminProductsListViewProps) {
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<number | null>(
    null,
  );
  const [removedProductIds, setRemovedProductIds] = useState<number[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<number | null>(null);

  function requestDelete(product: Product) {
    setDeletingProduct(product);
    setDeleteError(null);
  }

  function closeDeleteDialog() {
    if (isDeleting) return;
    setDeletingProduct(null);
    setDeleteError(null);
  }

  async function confirmDelete() {
    if (!deletingProduct || isDeleting) return;

    const product = deletingProduct;
    setIsDeleting(true);
    setDeleteError(null);
    setDeletingProductId(product.id);
    setDeletingProduct(null);
    try {
      await onDelete(product);
      setRemovedProductIds((currentIds) => [...currentIds, product.id]);
    } catch (error) {
      setDeletingProductId(null);
      setDeletingProduct(product);
      setDeleteError(
        error instanceof Error ? error.message : "Không thể xóa sản phẩm.",
      );
    } finally {
      setIsDeleting(false);
    }
  }

  async function updateStatus(product: Product, status: ProductStatus) {
    if (
      !canChangeStatus ||
      product.status === status ||
      updatingStatusId !== null
    )
      return;

    setStatusError(null);
    setUpdatingStatusId(product.id);
    try {
      await onStatusChange(product, status);
    } catch (error) {
      setStatusError(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật trạng thái sản phẩm.",
      );
    } finally {
      setUpdatingStatusId(null);
    }
  }

  const categories = useMemo(() => {
    const options = new Map<string, string>();
    products.forEach((product) => {
      if (product.category)
        options.set(product.category.slug, product.category.name);
    });
    return [...options.entries()].sort((first, second) =>
      first[1].localeCompare(second[1], "vi"),
    );
  }, [products]);

  const filteredProducts = useMemo(() => {
    const query = normalize(filters.search);
    return products.filter((product) => {
      const matchesSearch =
        !query ||
        normalize(
          [
            product.name,
            product.nameEn,
            product.sku,
            product.category?.name,
            product.brand?.name,
          ]
            .filter(Boolean)
            .join(" "),
        ).includes(query);
      const matchesCategory =
        filters.category === "ALL" ||
        product.category?.slug === filters.category;
      const matchesStatus =
        filters.status === "ALL" || product.status === filters.status;
      const matchesSaleType =
        filters.saleType === "ALL" || product.saleType === filters.saleType;
      return (
        matchesSearch && matchesCategory && matchesStatus && matchesSaleType
      );
    });
  }, [filters, products]);
  const visibleProducts = filteredProducts.filter(
    (product) => !removedProductIds.includes(product.id),
  );

  async function exportProducts() {
    if (isExporting || visibleProducts.length === 0) return;

    setIsExporting(true);
    setExportError(null);
    try {
      await exportProductsExcel(visibleProducts);
    } catch {
      setExportError("Không thể tạo file Excel. Vui lòng thử lại.");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <>
      <AdminPageHeading
        title="Quản lý sản phẩm"
        description="Quản lý dữ liệu catalogue, loại bán, trạng thái hiển thị và tồn kho tham chiếu."
        action={
          <div className="admin-heading-actions">
            <button
              className="admin-button"
              type="button"
              disabled={
                isLoading || isExporting || visibleProducts.length === 0
              }
              onClick={() => void exportProducts()}
            >
              <DownloadSimpleIcon size={17} weight="bold" />{" "}
              {isExporting ? "Đang tạo file..." : "Xuất Excel"}
            </button>
            <button
              className="admin-button admin-button--primary"
              type="button"
              onClick={onCreate}
            >
              <PlusIcon size={17} weight="bold" /> Thêm sản phẩm
            </button>
          </div>
        }
      />

      {exportError ? (
        <p className="admin-form-error" role="alert">
          {exportError}
        </p>
      ) : null}
      {statusError ? (
        <p className="admin-form-error" role="alert">
          {statusError}
        </p>
      ) : null}

      {isLoading ? (
        <AdminChiSoKhungXuong label="Đang tải số liệu sản phẩm" />
      ) : (
        <div className="admin-kpi-grid">
          <MetricCard
            label="Tổng sản phẩm"
            value={String(products.length)}
            helper="Toàn bộ catalogue"
            icon={<PackageIcon size={19} />}
          />
          <MetricCard
            label="Đang bán"
            value={String(
              products.filter((item) => item.status === "ACTIVE").length,
            )}
            helper="Hiển thị trên website"
            icon={<CheckCircleIcon size={19} />}
          />
          <MetricCard
            label="Mua trực tiếp"
            value={String(
              products.filter((item) => item.saleType === "DIRECT_ORDER")
                .length,
            )}
            helper="Có thể thêm vào giỏ"
            icon={<ShoppingCartSimpleIcon size={19} />}
          />
          <MetricCard
            label="Cần báo giá"
            value={String(
              products.filter((item) => item.saleType === "REQUEST_QUOTE")
                .length,
            )}
            helper="Chuyển sang liên hệ"
            icon={<ChartBarIcon size={19} />}
          />
        </div>
      )}

      <section
        className="admin-searchable-workspace"
        aria-label="Danh sách sản phẩm"
      >
        <AdminPanel className="admin-toolbar admin-commerce-toolbar">
          <label>
            <MagnifyingGlassIcon size={17} />
            <input
              value={filters.search}
              onChange={(event) =>
                onFiltersChange({ ...filters, search: event.target.value })
              }
              placeholder="Tìm theo tên, mã SKU, thương hiệu..."
            />
          </label>
          <div className="admin-commerce-toolbar__filters">
            <AdminSelect
              className="admin-inline-select"
              value={filters.category}
              onChange={(category) => onFiltersChange({ ...filters, category })}
              aria-label="Lọc danh mục"
              options={[
                { value: "ALL", label: "Tất cả danh mục" },
                ...categories.map(([slug, name]) => ({
                  value: slug,
                  label: name,
                })),
              ]}
            />
            <AdminSelect
              className="admin-inline-select admin-commerce-toolbar__status-filter"
              value={filters.status}
              onChange={(value) =>
                onFiltersChange({
                  ...filters,
                  status: value as ProductStatusFilter,
                })
              }
              aria-label="Lọc trạng thái"
              options={[
                { value: "ALL", label: "Tất cả trạng thái" },
                ...Object.entries(productStatusLabels).map(
                  ([value, label]) => ({ value, label }),
                ),
              ]}
            />
            <AdminSelect
              className="admin-inline-select"
              value={filters.saleType}
              onChange={(value) =>
                onFiltersChange({
                  ...filters,
                  saleType: value as ProductSaleFilter,
                })
              }
              aria-label="Lọc loại bán"
              options={[
                { value: "ALL", label: "Tất cả loại bán" },
                ...Object.entries(saleTypeLabels).map(([value, label]) => ({
                  value,
                  label,
                })),
              ]}
            />
          </div>
        </AdminPanel>

        {isLoading ? (
          <AdminPanel className="admin-table-panel admin-searchable-table-panel">
            <AdminBangKhungXuong
              columns={8}
              label="Đang tải danh sách sản phẩm"
            />
          </AdminPanel>
        ) : errorMessage ? (
          <AdminPanel className="admin-searchable-table-panel">
            <div className="admin-empty">
              <PackageIcon size={30} />
              <p>{errorMessage}</p>
              <button className="admin-button" type="button" onClick={onRetry}>
                Thử lại
              </button>
            </div>
          </AdminPanel>
        ) : (
          <AdminPanel className="admin-table-panel admin-searchable-table-panel">
            <div className="admin-table-wrap admin-searchable-table-wrap">
              <table className="admin-table admin-table--sticky-heading">
                <thead>
                  <tr>
                    <th>Sản phẩm</th>
                    <th>Mã SKU</th>
                    <th>Danh mục</th>
                    <th>Giá bán</th>
                    <th>Loại bán</th>
                    <th>Tồn kho</th>
                    <th className="admin-table__cell--center">Trạng thái</th>
                    <th className="admin-table__cell--actions">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProducts.map((product) => {
                    if (product.id === deletingProductId) {
                      return <ProductDeletingSkeletonRow key={product.id} />;
                    }

                    const image = getProductImage(product);
                    const available = product.availableStock ?? product.stock ?? 0;
                    return (
                      <tr key={product.id}>
                        <td>
                          <div className="admin-product-cell">
                            <span className="admin-product-thumb">
                              {image ? (
                                <img src={image} alt="" />
                              ) : (
                                <PackageIcon size={19} />
                              )}
                            </span>
                            <strong>{product.name}</strong>
                          </div>
                        </td>
                        <td>{product.sku}</td>
                        <td>
                          {product.category?.name ?? "Chưa phân loại"}
                          <small>
                            {product.brand?.name ?? "Chưa có thương hiệu"}
                          </small>
                        </td>
                        <td className="admin-table__price">
                          {formatCurrency(product.price)}
                        </td>
                        <td>{saleTypeLabels[product.saleType]}</td>
                        <td>
                          {typeof product.stock === "number"
                            ? <>{`${product.stock} ${product.unit ?? ""}`.trim()}
                                <small>Giữ {product.reservedStock ?? 0} · Khả dụng {available}
                                  {available < 1 && product.saleType === "DIRECT_ORDER" ? " · Hết hàng" : ""}</small></>
                            : "Chưa cập nhật"}
                        </td>
                        <td className="admin-table__cell--center">
                          <AdminSelect
                            className="admin-inline-select"
                            value={product.status}
                            onChange={(value) =>
                              void updateStatus(product, value as ProductStatus)
                            }
                            options={productStatusOptions}
                            disabled={
                              !canChangeStatus ||
                              updatingStatusId === product.id
                            }
                            aria-label={`Cập nhật trạng thái ${product.name}`}
                          />
                        </td>
                        <td className="admin-table__cell--actions">
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              onClick={() => onEdit(product)}
                              aria-label={`Chỉnh sửa ${product.name}`}
                            >
                              <PencilSimpleIcon size={17} />
                            </button>
                            <button
                              className="is-danger"
                              type="button"
                              onClick={() => requestDelete(product)}
                              aria-label={`Xóa ${product.name}`}
                            >
                              <TrashIcon size={17} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visibleProducts.length === 0 ? (
              <div className="admin-empty">
                <PackageIcon size={29} />
                <p>Không có sản phẩm phù hợp bộ lọc.</p>
              </div>
            ) : null}
          </AdminPanel>
        )}
      </section>

      {deletingProduct ? (
        <AdminModalPortal>
          <div
            className="admin-dialog-backdrop"
            role="presentation"
            onMouseDown={closeDeleteDialog}
          >
            <section
              className="admin-dialog admin-dialog--confirm"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="admin-delete-product-title"
              aria-describedby="admin-delete-product-description"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <header>
                <div>
                  <h2 id="admin-delete-product-title">Xóa sản phẩm?</h2>
                  <p id="admin-delete-product-description">
                    Bạn có chắc muốn xóa “{deletingProduct.name}” (
                    {deletingProduct.sku})? Thao tác này không thể hoàn tác.
                  </p>
                </div>
              </header>
              {deleteError ? (
                <div className="admin-dialog__body">
                  <p className="admin-form-error" role="alert">
                    {deleteError}
                  </p>
                </div>
              ) : null}
              <footer>
                <button
                  className="admin-button"
                  type="button"
                  disabled={isDeleting}
                  onClick={closeDeleteDialog}
                >
                  Hủy
                </button>
                <button
                  className="admin-button admin-button--danger"
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void confirmDelete()}
                >
                  {isDeleting ? "Đang xóa..." : "Xóa sản phẩm"}
                </button>
              </footer>
            </section>
          </div>
        </AdminModalPortal>
      ) : null}
    </>
  );
}

function ProductDeletingSkeletonRow() {
  return (
    <tr className="admin-product-row--deleting" aria-busy="true">
      <td>
        <div className="admin-product-cell">
          <KhungXuong className="admin-product-row-skeleton__thumb" />
          <span className="admin-product-row-skeleton__copy">
            <KhungXuong />
            <KhungXuong />
          </span>
        </div>
      </td>
      <td>
        <KhungXuong className="admin-product-row-skeleton__sku" />
      </td>
      <td>
        <KhungXuong className="admin-product-row-skeleton__category" />
      </td>
      <td>
        <KhungXuong className="admin-product-row-skeleton__price" />
      </td>
      <td>
        <KhungXuong className="admin-product-row-skeleton__sale-type" />
      </td>
      <td>
        <KhungXuong className="admin-product-row-skeleton__stock" />
      </td>
      <td className="admin-table__cell--center">
        <KhungXuong className="admin-product-row-skeleton__status" />
      </td>
      <td className="admin-table__cell--actions">
        <KhungXuong className="admin-product-row-skeleton__actions" />
      </td>
    </tr>
  );
}

async function exportProductsExcel(products: Product[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Báo cáo sản phẩm", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 4 }],
  });
  const exportedAt = new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
  const headers = [
    "STT",
    "Mã SKU",
    "Tên sản phẩm",
    "Danh mục",
    "Thương hiệu",
    "Giá bán (VND)",
    "Tồn kho",
    "Loại bán",
    "Trạng thái",
  ];

  worksheet.mergeCells("A1:I1");
  worksheet.getCell("A1").value = "BÁO CÁO DANH MỤC SẢN PHẨM";
  worksheet.mergeCells("A2:I2");
  worksheet.getCell("A2").value =
    `Xuất ngày ${exportedAt} · ${products.length} sản phẩm`;
  worksheet.getRow(4).values = headers;
  products.forEach((product, index) => {
    worksheet.addRow([
      index + 1,
      product.sku,
      product.name,
      product.category?.name ?? "Chưa phân loại",
      product.brand?.name ?? "Chưa có thương hiệu",
      toExcelNumber(product.price),
      product.stock ?? null,
      saleTypeLabels[product.saleType],
      productStatusLabels[product.status],
    ]);
  });

  worksheet.columns = [
    { width: 8 },
    { width: 22 },
    { width: 34 },
    { width: 24 },
    { width: 22 },
    { width: 18 },
    { width: 12 },
    { width: 18 },
    { width: 16 },
  ];
  worksheet.getRow(1).height = 30;
  worksheet.getRow(2).height = 22;
  worksheet.getCell("A1").font = {
    bold: true,
    size: 16,
    color: { argb: "FFFFFFFF" },
  };
  worksheet.getCell("A1").fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF9A6D2F" },
  };
  worksheet.getCell("A1").alignment = {
    horizontal: "center",
    vertical: "middle",
  };
  worksheet.getCell("A2").font = {
    italic: true,
    size: 10,
    color: { argb: "FF766E63" },
  };
  worksheet.getCell("A2").alignment = {
    horizontal: "center",
    vertical: "middle",
  };

  const headerRow = worksheet.getRow(4);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFC49545" },
    };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
  });

  const lastRow = products.length + 4;
  for (let rowNumber = 4; rowNumber <= lastRow; rowNumber += 1) {
    worksheet.getRow(rowNumber).eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE1D8CA" } },
        left: { style: "thin", color: { argb: "FFE1D8CA" } },
        bottom: { style: "thin", color: { argb: "FFE1D8CA" } },
        right: { style: "thin", color: { argb: "FFE1D8CA" } },
      };
    });
  }
  for (let rowNumber = 5; rowNumber <= lastRow; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    row.height = 31;
    row.alignment = { vertical: "middle", wrapText: true };
    if (rowNumber % 2 !== 0) {
      row.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFFFCF7" },
        };
      });
    }
    row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(6).numFmt = '#,##0 "₫"';
    row.getCell(6).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).numFmt = "#,##0";
    row.getCell(7).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(8).alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    row.getCell(9).alignment = { horizontal: "center", vertical: "middle" };
  }
  worksheet.autoFilter = { from: "A4", to: `I${lastRow}` };
  worksheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  const buffer = await workbook.xlsx.writeBuffer();
  downloadFile(
    `cmid-bao-cao-san-pham-${new Date().toISOString().slice(0, 10)}.xlsx`,
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
}

function toExcelNumber(value: string | number | null): number | null {
  if (value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function downloadFile(fileName: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function AdminOrdersView({
  database,
  isLoading,
  errorMessage,
  selectedOrderId,
  onRetry,
  onCloseOrderDetail,
  onStatusChange,
  onMarkPaid,
  onCreateRefund,
  onRefundStatusChange,
}: AdminOrdersViewProps) {
  const [activeTab, setActiveTab] = useState<OrderFilter>("ALL");
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("ALL");
  const [search, setSearch] = useState("");
  const requestedOrder = selectedOrderId
    ? database.orders.find((item) => item.id === selectedOrderId)
    : undefined;
  const [lastRequestedOrder, setLastRequestedOrder] = useState(requestedOrder);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(requestedOrder ?? null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  if (requestedOrder !== lastRequestedOrder) {
    setLastRequestedOrder(requestedOrder);
    if (requestedOrder) setSelectedOrder(requestedOrder);
  }

  function closeOrderDetail() {
    setSelectedOrder(null);
    onCloseOrderDetail();
  }

  const filteredOrders = useMemo(() => {
    const query = normalize(search);
    return database.orders.filter((order) => {
      const matchesTab = activeTab === "ALL" || order.status === activeTab;
      const matchesPayment =
        paymentFilter === "ALL" || order.paymentStatus === paymentFilter;
      const matchesSearch =
        !query ||
        normalize(
          [
            order.id,
            order.customer,
            order.email,
            order.phone,
            ...order.items.map((item) => item.name),
          ].join(" "),
        ).includes(query);
      return matchesTab && matchesPayment && matchesSearch;
    });
  }, [activeTab, database.orders, paymentFilter, search]);

  async function updateStatus(orderId: string, status: AdminOrder["status"], note?: string) {
    setActionError(null);
    try {
      const updatedOrder = await onStatusChange(orderId, status, note);
      setSelectedOrder((current) =>
        current?.id === orderId ? updatedOrder : current,
      );
    } catch (error) {
      if (note) throw error;
      setActionError(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật trạng thái đơn hàng.",
      );
    }
  }

  async function markPaid(orderId: string) {
    setActionError(null);
    try {
      const updatedOrder = await onMarkPaid(orderId);
      setSelectedOrder((current) =>
        current?.id === orderId ? updatedOrder : current,
      );
      return updatedOrder;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Không thể xác nhận thanh toán.";
      setActionError(message);
      throw error;
    }
  }

  async function createRefund(orderId: string, amount: number, reason: string) {
    setActionError(null);
    try {
      const updatedOrder = await onCreateRefund(orderId, amount, reason);
      setSelectedOrder((current) =>
        current?.id === orderId ? updatedOrder : current,
      );
      return updatedOrder;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Không thể tạo yêu cầu hoàn tiền.";
      setActionError(message);
      throw error;
    }
  }

  async function updateRefundStatus(
    refundId: string,
    status: AdminOrder["refunds"][number]["status"],
    proof?: string,
  ) {
    setActionError(null);
    try {
      const updatedOrder = await onRefundStatusChange(refundId, status, proof);
      setSelectedOrder((current) =>
        current?.id === updatedOrder.id ? updatedOrder : current,
      );
      return updatedOrder;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Không thể cập nhật hoàn tiền.";
      setActionError(message);
      throw error;
    }
  }

  async function exportOrders() {
    if (isExporting || filteredOrders.length === 0) return;

    setIsExporting(true);
    setActionError(null);
    try {
      await exportOrdersExcel(filteredOrders);
    } catch {
      setActionError("Không thể tạo file Excel đơn hàng. Vui lòng thử lại.");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <>
      <AdminPageHeading
        title="Quản lý đơn hàng"
        description="Tiếp nhận đơn từ website, kiểm tra thanh toán và theo dõi tiến độ xử lý."
        action={
          <button
            className="admin-button"
            type="button"
            disabled={isLoading || isExporting || filteredOrders.length === 0}
            onClick={() => void exportOrders()}
          >
            <DownloadSimpleIcon size={17} />{" "}
            {isExporting ? "Đang tạo file..." : "Xuất Excel"}
          </button>
        }
      />

      <div
        className="admin-order-tabs"
        role="tablist"
        aria-label="Trạng thái đơn hàng"
      >
        <button
          className={activeTab === "ALL" ? "is-active" : ""}
          type="button"
          onClick={() => setActiveTab("ALL")}
        >
          Tất cả <b>{database.orders.length}</b>
        </button>
        {orderStatuses.map((status) => (
          <button
            className={activeTab === status ? "is-active" : ""}
            key={status}
            type="button"
            onClick={() => setActiveTab(status)}
          >
            {status}{" "}
            <b>
              {
                database.orders.filter((order) => order.status === status)
                  .length
              }
            </b>
          </button>
        ))}
      </div>

      <section
        className="admin-orders-workspace"
        aria-label="Danh sách đơn hàng"
      >
        <AdminPanel className="admin-toolbar admin-commerce-toolbar">
          <label>
            <MagnifyingGlassIcon size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm mã đơn, khách hàng, sản phẩm..."
            />
          </label>
          <AdminSelect
            className="admin-inline-select admin-orders-toolbar__payment-filter"
            value={paymentFilter}
            onChange={(value) => setPaymentFilter(value as PaymentFilter)}
            aria-label="Lọc thanh toán"
            options={[
              { value: "ALL", label: "Tất cả thanh toán" },
              ...paymentStatuses.map((status) => ({
                value: status,
                label: status,
              })),
            ]}
          />
        </AdminPanel>

        <AdminPanel className="admin-table-panel admin-orders-table-panel">
          {errorMessage ? (
            <div className="admin-load-error" role="alert">
              <p>{errorMessage}</p>
              <button className="admin-button" type="button" onClick={onRetry}>
                Thử lại
              </button>
            </div>
          ) : null}
          {actionError ? (
            <p className="admin-form-error admin-orders-error" role="alert">
              {actionError}
            </p>
          ) : null}
          {isLoading ? (
            <AdminBangKhungXuong
              columns={7}
              label="Đang tải danh sách đơn hàng"
            />
          ) : (
            <div className="admin-table-wrap admin-orders-table-wrap">
              <table className="admin-table admin-table--sticky-heading">
                <thead>
                  <tr>
                    <th>Mã đơn</th>
                    <th>Khách hàng</th>
                    <th>Sản phẩm</th>
                    <th>Tổng giá trị</th>
                    <th className="admin-table__cell--center">Thanh toán</th>
                    <th className="admin-table__cell--center">Trạng thái</th>
                    <th className="admin-table__cell--actions">Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <strong>{order.id}</strong>
                        <small>{formatDate(order.createdAt)}</small>
                      </td>
                      <td>
                        {order.customer}
                        <small>
                          {order.phone || order.email || "Chưa có liên hệ"}
                        </small>
                      </td>
                      <td>{summarizeOrderItems(order)}</td>
                      <td className="admin-table__price">
                        {formatCurrency(order.total)}
                      </td>
                      <td className="admin-table__cell--center">
                        <AdminStatus>{order.paymentStatus}</AdminStatus>
                        {order.legacyPaymentReviewRequired ? <small>Đơn cũ cần đối soát</small> : null}
                      </td>
                      <td className="admin-table__cell--center">
                        <AdminSelect
                          className="admin-inline-select admin-order-status-select"
                          value={order.status}
                          disabled={order.legacyPaymentReviewRequired}
                          onChange={(value) =>
                            void updateStatus(
                              order.id,
                              value as AdminOrder["status"],
                            )
                          }
                          aria-label={`Trạng thái đơn ${order.id}`}
                          options={orderStatusOptions}
                          showAllOptions
                        />
                      </td>
                      <td className="admin-table__cell--actions">
                        <button
                          className="admin-row-action"
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          aria-label={`Xem đơn ${order.id}`}
                        >
                          <EyeIcon size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!isLoading && !errorMessage && filteredOrders.length === 0 ? (
            <div className="admin-empty">
              <ShoppingCartSimpleIcon size={29} />
              <p>Không có đơn hàng phù hợp bộ lọc.</p>
            </div>
          ) : null}
        </AdminPanel>
      </section>

      {selectedOrder ? (
        <OrderDetailDialog
          order={selectedOrder}
          onClose={closeOrderDetail}
          onStatusChange={(status, note) => updateStatus(selectedOrder.id, status, note)}
          onMarkPaid={() => markPaid(selectedOrder.id)}
          onCreateRefund={(amount, reason) =>
            createRefund(selectedOrder.id, amount, reason)
          }
          onRefundStatusChange={updateRefundStatus}
        />
      ) : null}
    </>
  );
}

export function AdminReportsView({
  products,
  database,
  isLoading,
}: AdminReportsViewProps) {
  const [period, setPeriod] = useState<ReportPeriod>("365");
  const [revenueChartGrouping, setRevenueChartGrouping] =
    useState<RevenueChartGrouping>("month");
  const [revenueChartPage, setRevenueChartPage] = useState(0);
  const reportingAnchor = getReportingAnchor(database.orders);
  const orders = useMemo(
    () => filterOrdersByPeriod(database.orders, period, reportingAnchor),
    [database.orders, period, reportingAnchor],
  );
  const validOrders = orders.filter((order) => order.status !== "Đã hủy");
  const paidOrders = orders.filter(
    (order) => getRecognizedOrderRevenue(order) > 0,
  );
  const revenue = sum(paidOrders.map(getRecognizedOrderRevenue));
  const averageOrder =
    validOrders.length > 0
      ? Math.round(
          sum(validOrders.map((order) => order.total)) / validOrders.length,
        )
      : 0;
  const completionRate =
    validOrders.length > 0
      ? Math.round(
          (validOrders.filter((order) => order.status === "Hoàn thành").length /
            validOrders.length) *
            100,
        )
      : 0;
  const revenueChartAnchor = getRevenueChartAnchor(
    reportingAnchor,
    revenueChartGrouping,
    revenueChartPage,
  );
  const revenueChart = getRevenueChartData(
    orders,
    revenueChartGrouping,
    revenueChartAnchor,
  );
  const maxRevenue = Math.max(1, ...revenueChart.map((item) => item.value));
  const topProducts = aggregateProducts(validOrders);
  const maxStatusCount = Math.max(
    1,
    ...orderStatuses.map(
      (status) => orders.filter((order) => order.status === status).length,
    ),
  );

  if (isLoading) {
    return <AdminBaoCaoKhungXuong />;
  }

  return (
    <>
      <AdminPageHeading
        title="Báo cáo & thống kê"
        description="Theo dõi doanh thu, hiệu quả xử lý đơn và nhóm sản phẩm được quan tâm."
        action={
          <div className="admin-heading-actions">
            <AdminSelect
              className="admin-inline-select"
              value={period}
              onChange={(value) => setPeriod(value as ReportPeriod)}
              aria-label="Kỳ báo cáo"
              options={[
                { value: "30", label: "30 ngày gần nhất" },
                { value: "90", label: "90 ngày gần nhất" },
                { value: "365", label: "12 tháng gần nhất" },
                { value: "ALL", label: "Toàn bộ dữ liệu" },
              ]}
            />
            <button
              className="admin-button admin-button--primary"
              type="button"
              onClick={() => exportReportCsv(orders)}
            >
              <DownloadSimpleIcon size={17} /> Xuất báo cáo CSV
            </button>
          </div>
        }
      />

      <div className="admin-kpi-grid">
        <MetricCard
          label="Doanh thu"
          value={formatCurrency(revenue)}
          helper={`${paidOrders.length} đơn đã thanh toán`}
          icon={<TrendUpIcon size={19} />}
          highlighted
        />
        <MetricCard
          label="Đơn hàng"
          value={String(orders.length)}
          helper={`${validOrders.length} đơn hợp lệ`}
          icon={<ShoppingCartSimpleIcon size={19} />}
        />
        <MetricCard
          label="Giá trị trung bình"
          value={formatCurrency(averageOrder)}
          helper="Trên mỗi đơn hợp lệ"
          icon={<ChartBarIcon size={19} />}
        />
        <MetricCard
          label="Tỷ lệ hoàn thành"
          value={`${completionRate}%`}
          helper={`${products.length} sản phẩm đang quản lý`}
          icon={<CheckCircleIcon size={19} />}
        />
      </div>

      <AdminPanel className="admin-commerce-chart-panel">
        <div className="admin-commerce-chart-panel__header">
          <h2>
            Doanh thu theo{" "}
            {revenueChartGrouping === "day"
              ? "ngày"
              : revenueChartGrouping === "month"
                ? "tháng"
                : "năm"}
          </h2>
          <div className="admin-commerce-chart-panel__actions">
            <div
              className="admin-chart-pagination"
              aria-label="Điều hướng kỳ doanh thu"
            >
              <button
                type="button"
                onClick={() => setRevenueChartPage((current) => current + 1)}
                aria-label="Xem kỳ trước"
              >
                <CaretLeftIcon size={16} weight="bold" />
              </button>
              <button
                type="button"
                disabled={revenueChartPage === 0}
                onClick={() =>
                  setRevenueChartPage((current) => Math.max(0, current - 1))
                }
                aria-label="Xem kỳ tiếp theo"
              >
                <CaretRightIcon size={16} weight="bold" />
              </button>
            </div>
            <div
              className="admin-segmented-control"
              role="group"
              aria-label="Cách nhóm dữ liệu doanh thu"
            >
              {(
                [
                  ["day", "Ngày"],
                  ["month", "Tháng"],
                  ["year", "Năm"],
                ] as const
              ).map(([grouping, label]) => (
                <button
                  className={
                    revenueChartGrouping === grouping ? "is-active" : undefined
                  }
                  type="button"
                  key={grouping}
                  aria-pressed={revenueChartGrouping === grouping}
                  onClick={() => {
                    setRevenueChartGrouping(grouping);
                    setRevenueChartPage(0);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div
          className={`admin-commerce-chart admin-commerce-chart--wide admin-commerce-chart--${revenueChartGrouping}`}
          aria-label={`Biểu đồ doanh thu theo ${revenueChartGrouping === "day" ? "ngày" : revenueChartGrouping === "month" ? "tháng" : "năm"}`}
        >
          {revenueChart.map((item) => (
            <div className="admin-commerce-chart__column" key={item.key}>
              <span>{formatCompactCurrency(item.value)}</span>
              <i
                aria-hidden="true"
                style={
                  {
                    "--admin-commerce-bar": `${Math.max(3, Math.round((item.value / maxRevenue) * 100))}%`,
                  } as CSSProperties
                }
              />
              <b>{item.label}</b>
            </div>
          ))}
        </div>
      </AdminPanel>

      <div className="admin-dashboard-grid admin-commerce-report-grid">
        <AdminPanel
          title="Sản phẩm trong đơn hàng"
          className="admin-table-panel"
        >
          <div className="admin-table-wrap">
            <table className="admin-table admin-table--order-products">
              <colgroup>
                <col className="admin-table--order-products__product" />
                <col className="admin-table--order-products__quantity" />
                <col className="admin-table--order-products__revenue" />
              </colgroup>
              <thead>
                <tr>
                  <th>Sản phẩm</th>
                  <th>Số lượng</th>
                  <th>Doanh số</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.slice(0, 6).map((item) => (
                  <tr key={item.key}>
                    <td>
                      <strong>{item.name}</strong>
                      <small>{item.sku || "Chưa có SKU"}</small>
                    </td>
                    <td>{item.quantity}</td>
                    <td className="admin-table__price">
                      {formatCurrency(item.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {topProducts.length === 0 ? (
            <div className="admin-empty">
              <PackageIcon size={28} />
              <p>Chưa có dữ liệu sản phẩm trong kỳ.</p>
            </div>
          ) : null}
        </AdminPanel>

        <AdminPanel title="Phân bổ trạng thái đơn">
          <div className="admin-commerce-distribution">
            {orderStatuses.map((status) => {
              const count = orders.filter(
                (order) => order.status === status,
              ).length;
              return (
                <div key={status}>
                  <p>
                    <span>{status}</span>
                    <strong>{count}</strong>
                  </p>
                  <progress max={maxStatusCount} value={count}>
                    {count}
                  </progress>
                </div>
              );
            })}
          </div>
        </AdminPanel>
      </div>
    </>
  );
}

function AdminTongQuanKhungXuong({
  onNavigate,
}: {
  onNavigate: (view: AdminView) => void;
}) {
  return (
    <div
      className="admin-dashboard-skeleton"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Đang tải tổng quan</span>
      <AdminPageHeading
        title="Xin chào, Admin"
        description="Tổng hợp nhanh hoạt động thương mại và nội dung đang vận hành trên website CMID."
        action={
          <button
            className="admin-button admin-button--primary"
            type="button"
            onClick={() => onNavigate("reports")}
          >
            <ChartBarIcon size={17} /> Xem báo cáo
          </button>
        }
      />
      <AdminChiSoKhungXuong label="Đang tải số liệu tổng quan" />
      <div className="admin-dashboard-grid">
        <AdminRevenueLineChartKhungXuong />
        <AdminTasksKhungXuong />
      </div>
      <div className="admin-dashboard-grid">
        <AdminPanel title="Đơn hàng gần đây" className="admin-table-panel">
          <AdminBangKhungXuong
            columns={4}
            rows={5}
            minWidth={900}
            label="Đang tải đơn hàng gần đây"
          />
        </AdminPanel>
        <AdminRecentProductsKhungXuong />
      </div>
      <AdminActivityKhungXuong />
    </div>
  );
}

function AdminRevenueLineChartKhungXuong() {
  return (
    <AdminPanel className="admin-revenue-line-chart-panel admin-dashboard-skeleton__chart-panel">
      <header aria-hidden="true">
        <KhungXuong className="admin-dashboard-skeleton__chart-title" />
        <KhungXuong className="admin-dashboard-skeleton__chart-select" />
      </header>
      <div className="admin-dashboard-skeleton__line-chart" aria-hidden="true">
        <div className="admin-dashboard-skeleton__chart-axis">
          {Array.from({ length: 5 }, (_, index) => (
            <KhungXuong key={index} />
          ))}
        </div>
        <div className="admin-dashboard-skeleton__chart-plot">
          <div className="admin-dashboard-skeleton__chart-grid">
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
          <KhungXuong className="admin-dashboard-skeleton__chart-trace" />
          <div className="admin-dashboard-skeleton__chart-labels">
            {Array.from({ length: 6 }, (_, index) => (
              <KhungXuong key={index} />
            ))}
          </div>
        </div>
      </div>
    </AdminPanel>
  );
}

function AdminTasksKhungXuong() {
  return (
    <AdminPanel
      title="Việc cần xử lý"
      className="admin-panel--tasks admin-dashboard-skeleton__tasks"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div
          className="admin-dashboard-skeleton__task-row"
          key={index}
          aria-hidden="true"
        >
          <KhungXuong className="admin-dashboard-skeleton__task-icon" />
          <KhungXuong className="admin-dashboard-skeleton__task-copy" />
          <KhungXuong className="admin-dashboard-skeleton__task-action" />
        </div>
      ))}
    </AdminPanel>
  );
}

function AdminRecentProductsKhungXuong() {
  return (
    <AdminPanel
      title="Sản phẩm cập nhật gần đây"
      className="admin-panel--recent admin-dashboard-skeleton__recent"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div
          className="admin-dashboard-skeleton__recent-row"
          key={index}
          aria-hidden="true"
        >
          <KhungXuong className="admin-dashboard-skeleton__recent-thumbnail" />
          <div className="admin-dashboard-skeleton__recent-copy">
            <KhungXuong />
            <KhungXuong />
          </div>
          <KhungXuong className="admin-dashboard-skeleton__recent-price" />
        </div>
      ))}
    </AdminPanel>
  );
}

function AdminActivityKhungXuong() {
  return (
    <AdminPanel
      title="Nhật ký hoạt động"
      className="admin-activity admin-dashboard-skeleton__activity"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} aria-hidden="true">
          <KhungXuong className="admin-dashboard-skeleton__activity-icon" />
          <div className="admin-dashboard-skeleton__activity-copy">
            <KhungXuong />
            <KhungXuong />
          </div>
        </div>
      ))}
    </AdminPanel>
  );
}

function AdminBaoCaoKhungXuong() {
  return (
    <>
      <AdminPageHeading
        title="Báo cáo & thống kê"
        description="Theo dõi doanh thu, hiệu quả xử lý đơn và nhóm sản phẩm được quan tâm."
      />
      <AdminChiSoKhungXuong label="Đang tải số liệu báo cáo" />
      <AdminPanel title="Doanh thu theo kỳ" className="admin-table-panel">
        <AdminBangKhungXuong
          columns={6}
          rows={4}
          label="Đang tải biểu đồ doanh thu"
        />
      </AdminPanel>
      <div className="admin-dashboard-grid admin-commerce-report-grid">
        <AdminPanel
          title="Sản phẩm trong đơn hàng"
          className="admin-table-panel"
        >
          <AdminBangKhungXuong
            columns={3}
            rows={5}
            label="Đang tải dữ liệu sản phẩm"
          />
        </AdminPanel>
        <AdminPanel
          title="Phân bổ trạng thái đơn"
          className="admin-table-panel"
        >
          <AdminBangKhungXuong
            columns={2}
            rows={5}
            label="Đang tải phân bổ trạng thái"
          />
        </AdminPanel>
      </div>
    </>
  );
}

function MetricCard({
  label,
  value,
  helper,
  icon,
  highlighted = false,
}: {
  label: string;
  value: string;
  helper: string;
  icon: React.ReactNode;
  highlighted?: boolean;
}) {
  return (
    <article
      className={`admin-metric${highlighted ? " admin-metric--gold" : ""}`}
    >
      <span className="admin-metric__icon">{icon}</span>
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{helper}</small>
    </article>
  );
}

function RevenueLineChart({
  data,
}: {
  data: Array<{ key: string; label: string; value: number }>;
}) {
  const width = 680;
  const height = 230;
  // The final month label can be wider than the spacing left by the chart edge
  // (for example, "Tháng 10"). Reserve a real text-safe gutter so the SVG
  // viewport never clips the last label.
  const plot = { top: 18, right: 42, bottom: 39, left: 48 };
  const maximumValue = Math.max(...data.map((item) => item.value), 0);
  const chartMaximum = getRevenueChartMaximum(maximumValue);
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const points = data.map((item, index) => {
    const x =
      plot.left +
      (data.length <= 1
        ? plotWidth / 2
        : (plotWidth * index) / (data.length - 1));
    const y =
      chartMaximum === 0
        ? plot.top + plotHeight
        : plot.top + (1 - item.value / chartMaximum) * plotHeight;
    return { ...item, x, y };
  });
  const linePath = points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points.at(-1)?.x} ${plot.top + plotHeight} L ${points[0].x} ${plot.top + plotHeight} Z`
      : "";

  return (
    <div
      className="admin-revenue-line-chart"
      role="img"
      aria-label="Biểu đồ đường doanh thu theo tháng"
    >
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <defs>
          <linearGradient
            id="admin-revenue-line-fill"
            x1="0"
            x2="0"
            y1="0"
            y2="1"
          >
            <stop offset="0%" stopColor="#d5a456" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#d5a456" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {Array.from({ length: 5 }, (_, index) => {
          const value = chartMaximum * (1 - index / 4);
          const y = plot.top + (plotHeight * index) / 4;
          return (
            <g key={index}>
              <line
                className="admin-revenue-line-chart__grid"
                x1={plot.left}
                x2={width - plot.right}
                y1={y}
                y2={y}
              />
              <text
                className="admin-revenue-line-chart__axis"
                x={plot.left - 10}
                y={y + 4}
                textAnchor="end"
              >
                {chartMaximum === 0 ? "0 đ" : formatCompactCurrency(value)}
              </text>
            </g>
          );
        })}
        {areaPath ? (
          <path className="admin-revenue-line-chart__area" d={areaPath} />
        ) : null}
        {linePath ? (
          <path className="admin-revenue-line-chart__line" d={linePath} />
        ) : null}
        {points.map((point) => (
          <g key={point.key}>
            <text
              className="admin-revenue-line-chart__value"
              x={point.x}
              y={Math.max(plot.top + 12, point.y - 11)}
              textAnchor="middle"
            >
              {formatCompactCurrency(point.value)}
            </text>
            <circle
              className="admin-revenue-line-chart__point"
              cx={point.x}
              cy={point.y}
              r="3.5"
            />
            <text
              className="admin-revenue-line-chart__label"
              x={point.x}
              y={height - 10}
              textAnchor="middle"
            >
              {point.label.replace("Thg", "Tháng")}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function OrderDetailDialog({
  order,
  onClose,
  onStatusChange,
  onMarkPaid,
  onCreateRefund,
  onRefundStatusChange,
}: {
  order: AdminOrder;
  onClose: () => void;
  onStatusChange: (status: AdminOrder["status"], note?: string) => Promise<void>;
  onMarkPaid: () => Promise<AdminOrder>;
  onCreateRefund: (amount: number, reason: string) => Promise<AdminOrder>;
  onRefundStatusChange: (
    refundId: string,
    status: AdminOrder["refunds"][number]["status"],
    proof?: string,
  ) => Promise<AdminOrder>;
}) {
  const reservedRefundAmount = order.refunds
    .filter((refund) => refund.status !== "Từ chối")
    .reduce((sum, refund) => sum + refund.amount, 0);
  const remainingRefund = Math.max(0, order.total - reservedRefundAmount);
  const [refundAmount, setRefundAmount] = useState(String(remainingRefund));
  const [refundReason, setRefundReason] = useState("");
  const [refundProof, setRefundProof] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const canMarkPaid =
    !order.legacyPaymentReviewRequired &&
    (order.paymentMethodCode === "BANK_TRANSFER" ||
      order.paymentMethodCode === "COD") &&
    (order.paymentStatus === "Chưa thanh toán" ||
      order.paymentStatus === "Thanh toán thất bại") &&
    order.status !== "Đã hủy" &&
    order.status !== "Đã trả hàng";
  const canRefund =
    (order.paymentStatus === "Đã thanh toán" ||
      order.paymentStatus === "Hoàn tiền một phần") &&
    remainingRefund >= 1_000;

  async function closeReviewedOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = reviewNote.trim();
    if (!note || isSaving) return;
    setDialogError(null);
    setIsSaving(true);
    try {
      await onStatusChange("Đã hủy", note);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Không thể đóng đơn đã đối soát.");
    } finally {
      setIsSaving(false);
    }
  }

  async function markPaid() {
    setDialogError(null);
    setIsSaving(true);
    try {
      await onMarkPaid();
    } catch (error) {
      setDialogError(
        error instanceof Error
          ? error.message
          : "Không thể xác nhận thanh toán.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function submitRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Math.round(Number(refundAmount));
    const reason = refundReason.trim();
    if (
      !Number.isSafeInteger(amount) ||
      amount < 1_000 ||
      amount > remainingRefund
    ) {
      setDialogError(
        `Số tiền hoàn phải từ 1.000đ đến ${formatCurrency(remainingRefund)}.`,
      );
      return;
    }
    if (!reason) {
      setDialogError("Vui lòng nhập lý do hoàn tiền.");
      return;
    }

    setDialogError(null);
    setIsSaving(true);
    try {
      const updatedOrder = await onCreateRefund(amount, reason);
      setRefundReason("");
      const nextReserved = updatedOrder.refunds
        .filter((refund) => refund.status !== "Từ chối")
        .reduce((sum, refund) => sum + refund.amount, 0);
      setRefundAmount(String(Math.max(0, updatedOrder.total - nextReserved)));
    } catch (error) {
      setDialogError(
        error instanceof Error
          ? error.message
          : "Không thể tạo yêu cầu hoàn tiền.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function changeRefundStatus(
    refundId: string,
    status: AdminOrder["refunds"][number]["status"],
  ) {
    const proof = refundProof[refundId]?.trim();
    if (status === "Hoàn tất" && !proof) {
      setDialogError("Nhập mã chứng từ của khoản hoàn tiền đã thực hiện.");
      return;
    }
    setDialogError(null);
    setIsSaving(true);
    try {
      await onRefundStatusChange(refundId, status, status === "Hoàn tất" ? proof : undefined);
    } catch (error) {
      setDialogError(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật hoàn tiền.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <AdminModalPortal>
      <div
        className="admin-dialog-backdrop"
        role="presentation"
        onMouseDown={onClose}
      >
        <section
          className="admin-dialog admin-order-detail-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-order-detail-title"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <header>
            <div>
              <h2 id="admin-order-detail-title">Thông tin chi tiết đơn hàng</h2>
              <p>
                {order.id} · Được tạo lúc {formatDateTime(order.createdAt)}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Đóng chi tiết">
              <XIcon size={19} />
            </button>
          </header>

          <div className="admin-dialog__body admin-order-detail">
            <div className="admin-order-detail__summary">
              <div>
                <span>Khách hàng</span>
                <strong>{order.customer}</strong>
                <small>
                  {order.email || "Chưa có email"} ·{" "}
                  {order.phone || "Chưa có số điện thoại"}
                </small>
              </div>
              <div>
                <span>Thanh toán</span>
                <strong>{order.paymentStatus}</strong>
                <small>{order.paymentMethod || "Chưa chọn phương thức"}</small>
              </div>
              <div>
                <span>Địa chỉ giao hàng</span>
                <strong>{order.address || "Chưa cập nhật địa chỉ"}</strong>
              </div>
            </div>

            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Sản phẩm</th>
                    <th>SKU</th>
                    <th>Số lượng</th>
                    <th>Đơn giá</th>
                    <th>Thành tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item, index) => (
                    <tr key={`${item.productId}-${item.sku}-${index}`}>
                      <td>
                        <div className="admin-product-cell">
                          <span className="admin-product-thumb">
                            {item.image ? (
                              <img src={item.image} alt="" />
                            ) : (
                              <PackageIcon size={18} />
                            )}
                          </span>
                          <strong>{item.name}</strong>
                        </div>
                      </td>
                      <td>{item.sku || "Chưa có"}</td>
                      <td>{item.quantity}</td>
                      <td>{formatCurrency(item.price)}</td>
                      <td className="admin-table__price">
                        {formatCurrency(item.price * item.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="admin-order-detail__totals">
              <div>
                <dt>Tạm tính</dt>
                <dd>{formatCurrency(order.subtotal)}</dd>
              </div>
              <div>
                <dt>VAT</dt>
                <dd>{formatCurrency(order.vat)}</dd>
              </div>
              {order.refundedAmount > 0 ? (
                <div>
                  <dt>Đã hoàn</dt>
                  <dd>-{formatCurrency(order.refundedAmount)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Tổng cộng</dt>
                <dd>{formatCurrency(order.total)}</dd>
              </div>
            </dl>
            {order.note ? (
              <div className="admin-note-block">
                <p>
                  <strong>Ghi chú:</strong> {order.note}
                </p>
              </div>
            ) : null}

            {dialogError ? (
              <p className="admin-form-error" role="alert">
                {dialogError}
              </p>
            ) : null}

            {order.refunds.length > 0 ? (
              <section className="admin-order-refunds">
                <h3>Lịch sử hoàn tiền</h3>
                {order.refunds.map((refund) => {
                  const statusOptions = [
                    refund.status,
                    ...allowedRefundTransitions[refund.status],
                  ].map((status) => ({ value: status, label: status }));
                  const isManualMutable =
                    allowedRefundTransitions[refund.status].length > 0;
                  return (
                    <article key={refund.id}>
                      <div>
                        <strong>{formatCurrency(refund.amount)}</strong>
                        <span>{refund.reason}</span>
                        <small>
                          Xử lý thủ công{" "}
                          · {formatDateTime(refund.createdAt)}
                        </small>
                        {refund.processedBy ? (
                          <small>
                            Xử lý bởi {refund.processedBy}
                            {refund.processedAt
                              ? ` · ${formatDateTime(refund.processedAt)}`
                              : ""}
                          </small>
                        ) : null}
                        {refund.status === "Đang hoàn tiền" ? (
                          <label>
                            Mã chứng từ hoàn thực tế
                            <input value={refundProof[refund.id] ?? ""} maxLength={200}
                              onChange={event => setRefundProof(current => ({ ...current, [refund.id]: event.target.value }))} />
                          </label>
                        ) : null}
                      </div>
                      <AdminSelect
                        className="admin-inline-select admin-order-refunds__status"
                        value={refund.status}
                        disabled={!isManualMutable || isSaving}
                        onChange={(value) =>
                          void changeRefundStatus(
                            refund.id,
                            value as typeof refund.status,
                          )
                        }
                        aria-label={`Trạng thái hoàn tiền ${refund.id}`}
                        options={statusOptions}
                      />
                    </article>
                  );
                })}
              </section>
            ) : null}

            {order.statusHistory.length > 0 ? (
              <section className="admin-order-history">
                <h3>Lịch sử trạng thái</h3>
                {order.statusHistory.map((entry) => (
                  <article key={entry.id}>
                    <span>
                      {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                      <strong>{entry.toStatus}</strong>
                    </span>
                    <small>
                      {entry.actor} · {formatDateTime(entry.createdAt)}
                    </small>
                    {entry.note ? <p>{entry.note}</p> : null}
                  </article>
                ))}
              </section>
            ) : null}

            {canRefund ? (
              <form className="admin-order-refund-form" onSubmit={submitRefund}>
                <h3>Tạo yêu cầu hoàn tiền</h3>
                <div className="admin-form-grid admin-form-grid--two">
                  <label className="admin-field">
                    <span>Số tiền hoàn (VNĐ)</span>
                    <input
                      type="number"
                      min="1000"
                      max={remainingRefund}
                      step="1000"
                      value={refundAmount}
                      onChange={(event) => setRefundAmount(event.target.value)}
                      required
                    />
                    <small>
                      Còn có thể hoàn: {formatCurrency(remainingRefund)}
                    </small>
                  </label>
                  <label className="admin-field">
                    <span>Lý do hoàn tiền</span>
                    <input
                      value={refundReason}
                      maxLength={500}
                      onChange={(event) => setRefundReason(event.target.value)}
                      required
                    />
                    <small>
                      COD/chuyển khoản cần xác nhận thủ công.
                    </small>
                  </label>
                </div>
                <button
                  className="admin-button admin-button--danger"
                  type="submit"
                  disabled={isSaving}
                >
                  {isSaving ? "Đang xử lý..." : "Tạo yêu cầu hoàn tiền"}
                </button>
              </form>
            ) : null}
          </div>

          {order.legacyPaymentReviewRequired ? (
            <form className="admin-panel" onSubmit={(event) => void closeReviewedOrder(event)}>
              <h3>Đơn cũ cần đối soát</h3>
              <p>Đối chiếu sao kê trước khi đóng đơn. Hàng tiếp tục được giữ trong thời gian kiểm tra.</p>
              <label>
                Ghi chú xác nhận chưa nhận tiền
                <textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} required />
              </label>
              <button className="admin-button admin-button--danger" type="submit" disabled={isSaving || !reviewNote.trim()}>
                Xác nhận chưa thu tiền và giải phóng hàng
              </button>
            </form>
          ) : null}
          <footer>
            {canMarkPaid ? (
              <button
                className="admin-button admin-button--primary"
                type="button"
                disabled={isSaving}
                onClick={() => void markPaid()}
              >
                Xác nhận đã thanh toán
              </button>
            ) : null}
            <button className="admin-button" type="button" onClick={onClose}>
              Đóng
            </button>
            <AdminSelect
              className="admin-inline-select admin-order-detail__status-select"
              value={order.status}
              disabled={isSaving || order.legacyPaymentReviewRequired}
              onChange={(value) =>
                void onStatusChange(value as AdminOrder["status"])
              }
              aria-label="Cập nhật trạng thái đơn hàng"
              options={orderStatusOptions}
              showAllOptions
            />
          </footer>
        </section>
      </div>
    </AdminModalPortal>
  );
}

function getProductImage(product: Product) {
  return (
    product.images.find((image) => image.isPrimary)?.imageUrl ??
    product.images[0]?.imageUrl ??
    ""
  );
}

function countLowStockProducts(products: Product[]) {
  return products.filter(
    (product) => (product.availableStock ?? product.stock ?? Infinity) <= 5,
  ).length;
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase("vi");
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function getRecognizedOrderRevenue(order: AdminOrder) {
  if (order.paymentStatus === "Đã hoàn tiền")
    return 0;
  if (
    order.paymentStatus !== "Đã thanh toán" &&
    order.paymentStatus !== "Hoàn tiền một phần"
  )
    return 0;
  return Math.max(0, order.total - order.refundedAmount);
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Chưa có ngày"
    : date.toLocaleDateString("vi-VN");
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Chưa có thời gian"
    : date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

function formatCompactCurrency(value: number) {
  if (value === 0) return "0 đ";
  if (value >= 1_000_000_000) return `${trimNumber(value / 1_000_000_000)} tỷ`;
  if (value >= 1_000_000) return `${trimNumber(value / 1_000_000)} tr`;
  if (value >= 1_000) return `${trimNumber(value / 1_000)} nghìn`;
  return formatCurrency(value);
}

function getRevenueChartMaximum(value: number) {
  if (value <= 0) return 0;
  const desiredStep = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(desiredStep));
  const normalizedStep = desiredStep / magnitude;
  const niceStep =
    [1, 1.5, 2, 2.5, 5, 10].find((step) => step >= normalizedStep) ?? 10;
  return niceStep * magnitude * 4;
}

function trimNumber(value: number) {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(
    value,
  );
}

function summarizeOrderItems(order: AdminOrder) {
  const firstItem = order.items[0];
  if (!firstItem) return "Chưa có sản phẩm";
  if (order.items.length === 1) return firstItem.name;
  return `${firstItem.name} và ${order.items.length - 1} sản phẩm khác`;
}

function getReportingAnchor(orders: AdminOrder[]) {
  const timestamps = orders
    .map((order) => new Date(order.createdAt).getTime())
    .filter(Number.isFinite);
  return new Date(Math.max(Date.now(), ...timestamps));
}

function filterOrdersByPeriod(
  orders: AdminOrder[],
  period: ReportPeriod,
  anchor: Date,
) {
  if (period === "ALL") return orders;
  const minimum = anchor.getTime() - Number(period) * 24 * 60 * 60 * 1000;
  return orders.filter((order) => {
    const timestamp = new Date(order.createdAt).getTime();
    return (
      Number.isFinite(timestamp) &&
      timestamp >= minimum &&
      timestamp <= anchor.getTime()
    );
  });
}

function getMonthlyRevenue(
  orders: AdminOrder[],
  length: number,
  anchor = getReportingAnchor(orders),
) {
  const months = Array.from({ length }, (_, reverseIndex) => {
    const date = new Date(
      anchor.getFullYear(),
      anchor.getMonth() - (length - reverseIndex - 1),
      1,
    );
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
      label: `Thg ${date.getMonth() + 1}`,
      value: 0,
    };
  });
  const byKey = new Map(months.map((month) => [month.key, month]));

  orders.forEach((order) => {
    const revenue = getRecognizedOrderRevenue(order);
    if (revenue <= 0) return;
    const date = new Date(order.createdAt);
    if (Number.isNaN(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const month = byKey.get(key);
    if (month) month.value += revenue;
  });

  return months;
}

function getRevenueChartData(
  orders: AdminOrder[],
  grouping: RevenueChartGrouping,
  anchor: Date,
) {
  if (grouping === "day") return getDailyRevenue(orders, 7, anchor);
  if (grouping === "year") return getYearlyRevenue(orders, 5, anchor);
  return getMonthlyRevenue(orders, 12, anchor);
}

function getRevenueChartAnchor(
  anchor: Date,
  grouping: RevenueChartGrouping,
  page: number,
) {
  const chartAnchor = new Date(anchor);
  if (grouping === "day") chartAnchor.setDate(chartAnchor.getDate() - page);
  if (grouping === "month") chartAnchor.setMonth(chartAnchor.getMonth() - page);
  if (grouping === "year")
    chartAnchor.setFullYear(chartAnchor.getFullYear() - page);
  return chartAnchor;
}

function getDailyRevenue(orders: AdminOrder[], length: number, anchor: Date) {
  const days = Array.from({ length }, (_, reverseIndex) => {
    const date = new Date(anchor);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (length - reverseIndex - 1));
    return {
      key: formatDateKey(date),
      label: date.toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
      }),
      value: 0,
    };
  });
  const byKey = new Map(days.map((day) => [day.key, day]));

  orders.forEach((order) => {
    const revenue = getRecognizedOrderRevenue(order);
    if (revenue <= 0) return;
    const date = new Date(order.createdAt);
    if (Number.isNaN(date.getTime())) return;
    const day = byKey.get(formatDateKey(date));
    if (day) day.value += revenue;
  });

  return days;
}

function getYearlyRevenue(orders: AdminOrder[], length: number, anchor: Date) {
  const years = Array.from({ length }, (_, reverseIndex) => {
    const year = anchor.getFullYear() - (length - reverseIndex - 1);
    return { key: String(year), label: `Năm ${year}`, value: 0 };
  });
  const byKey = new Map(years.map((year) => [year.key, year]));

  orders.forEach((order) => {
    const revenue = getRecognizedOrderRevenue(order);
    if (revenue <= 0) return;
    const date = new Date(order.createdAt);
    if (Number.isNaN(date.getTime())) return;
    const year = byKey.get(String(date.getFullYear()));
    if (year) year.value += revenue;
  });

  return years;
}

function formatDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function aggregateProducts(orders: AdminOrder[]) {
  const products = new Map<
    string,
    {
      key: string;
      name: string;
      sku: string;
      quantity: number;
      revenue: number;
    }
  >();
  orders.forEach((order) => {
    if (order.status === "Đã hủy") return;
    order.items.forEach((item) => {
      const key = item.sku || `${item.productId}-${item.name}`;
      const current = products.get(key) ?? {
        key,
        name: item.name,
        sku: item.sku,
        quantity: 0,
        revenue: 0,
      };
      current.quantity += item.quantity;
      current.revenue += item.price * item.quantity;
      products.set(key, current);
    });
  });
  return [...products.values()].sort(
    (first, second) => second.revenue - first.revenue,
  );
}

async function exportOrdersExcel(orders: AdminOrder[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("Báo cáo đơn hàng", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 4 }],
  });
  const exportedAt = new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
  const headers = [
    "STT",
    "Mã đơn",
    "Ngày đặt",
    "Khách hàng",
    "Email",
    "Điện thoại",
    "Sản phẩm",
    "Tổng giá trị (VND)",
    "Đã hoàn (VND)",
    "Doanh thu thuần (VND)",
    "Thanh toán",
    "Trạng thái",
  ];

  worksheet.mergeCells("A1:L1");
  worksheet.getCell("A1").value = "BÁO CÁO ĐƠN HÀNG";
  worksheet.mergeCells("A2:L2");
  worksheet.getCell("A2").value =
    `Xuất ngày ${exportedAt} · ${orders.length} đơn hàng`;
  worksheet.getRow(4).values = headers;
  orders.forEach((order, index) => {
    worksheet.addRow([
      index + 1,
      order.id,
      formatDate(order.createdAt),
      order.customer,
      order.email,
      order.phone,
      order.items.map((item) => `${item.name} x${item.quantity}`).join("; "),
      order.total,
      order.refundedAmount,
      getRecognizedOrderRevenue(order),
      order.paymentStatus,
      order.status,
    ]);
  });

  worksheet.columns = [
    { width: 8 },
    { width: 16 },
    { width: 14 },
    { width: 24 },
    { width: 28 },
    { width: 17 },
    { width: 42 },
    { width: 20 },
    { width: 18 },
    { width: 24 },
    { width: 21 },
    { width: 18 },
  ];
  worksheet.getRow(1).height = 30;
  worksheet.getRow(2).height = 22;
  worksheet.getCell("A1").font = {
    bold: true,
    size: 16,
    color: { argb: "FFFFFFFF" },
  };
  worksheet.getCell("A1").fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF9A6D2F" },
  };
  worksheet.getCell("A1").alignment = {
    horizontal: "center",
    vertical: "middle",
  };
  worksheet.getCell("A2").font = {
    italic: true,
    size: 10,
    color: { argb: "FF766E63" },
  };
  worksheet.getCell("A2").alignment = {
    horizontal: "center",
    vertical: "middle",
  };

  const headerRow = worksheet.getRow(4);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFC49545" },
    };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
  });

  const lastRow = orders.length + 4;
  for (let rowNumber = 4; rowNumber <= lastRow; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE1D8CA" } },
        left: { style: "thin", color: { argb: "FFE1D8CA" } },
        bottom: { style: "thin", color: { argb: "FFE1D8CA" } },
        right: { style: "thin", color: { argb: "FFE1D8CA" } },
      };
    });
    if (rowNumber < 5) continue;

    row.height = 36;
    row.alignment = { vertical: "middle", wrapText: true };
    if (rowNumber % 2 !== 0) {
      row.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFFFCF7" },
        };
      });
    }
    for (const cellNumber of [1, 3, 8, 9, 10, 11, 12]) {
      row.getCell(cellNumber).alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
    }
    for (const cellNumber of [8, 9, 10]) {
      row.getCell(cellNumber).numFmt = '#,##0 "₫"';
    }
  }
  worksheet.autoFilter = { from: "A4", to: `L${lastRow}` };
  worksheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  const buffer = await workbook.xlsx.writeBuffer();
  downloadFile(
    `cmid-bao-cao-don-hang-${new Date().toISOString().slice(0, 10)}.xlsx`,
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
}

function exportReportCsv(orders: AdminOrder[]) {
  downloadCsv(
    `cmid-bao-cao-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      "Mã đơn",
      "Ngày",
      "Khách hàng",
      "Tạm tính",
      "VAT",
      "Tổng cộng",
      "Đã hoàn",
      "Doanh thu thuần",
      "Thanh toán",
      "Trạng thái",
    ],
    orders.map((order) => [
      order.id,
      formatDate(order.createdAt),
      order.customer,
      order.subtotal,
      order.vat,
      order.total,
      order.refundedAmount,
      getRecognizedOrderRevenue(order),
      order.paymentStatus,
      order.status,
    ]),
  );
}

function downloadCsv(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
) {
  const separator = ";";
  const content = [headers, ...rows]
    .map((row) => row.map(escapeCsvValue).join(separator))
    .join("\r\n");
  // Excel in the Vietnamese locale expects a semicolon separator. UTF-16LE with
  // its BOM is recognized reliably by Excel on both macOS and Windows.
  const csv = `sep=${separator}\r\n${content}`;
  const url = URL.createObjectURL(
    new Blob([encodeUtf16Le(csv)], { type: "text/csv;charset=utf-16le" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function escapeCsvValue(value: string | number) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function encodeUtf16Le(value: string) {
  const bytes = new Uint8Array(2 + value.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;

  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    bytes[index * 2 + 2] = codeUnit & 0xff;
    bytes[index * 2 + 3] = codeUnit >> 8;
  }

  return bytes;
}
