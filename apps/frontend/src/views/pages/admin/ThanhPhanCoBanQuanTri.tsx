/*
 * Vai trò: Primitive UI Admin: panel, heading, modal, select, status, skeleton, pagination và confirm dialog.
 */
import {
  CaretDownIcon,
  CheckIcon,
  CheckCircleIcon,
  EyeIcon,
  EyeSlashIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { KhungXuong } from "../../components/common/KhungXuong";
import { AdminImageUpload } from "./TaiAnhLenQuanTri";
import { createAdminId } from "./CoSoDuLieuQuanTri";
import { getLocalizedAdminError } from "./ThongBaoLoiQuanTri";
import { useAdminCopy } from "./NguCanhNgonNguQuanTri";

export function AdminPageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const { t } = useAdminCopy();
  return (
    <div className="admin-page-heading">
      <div>
        <h1>{t(title)}</h1>
        <p>{t(description)}</p>
      </div>
      {action}
    </div>
  );
}

export function AdminPanel({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useAdminCopy();
  return (
    <section className={`admin-panel ${className}`}>
      {title ? <h2>{t(title)}</h2> : null}
      {children}
    </section>
  );
}

export function AdminChiSoKhungXuong({
  count = 4,
  label = "Đang tải số liệu",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div
      className="admin-kpi-grid admin-kpi-grid--skeleton"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <article
          className="admin-metric admin-metric--skeleton"
          key={index}
          aria-hidden="true"
        >
          <KhungXuong className="admin-metric__skeleton-icon" />
          <KhungXuong className="admin-metric__skeleton-label" />
          <KhungXuong className="admin-metric__skeleton-value" />
          <KhungXuong className="admin-metric__skeleton-helper" />
        </article>
      ))}
    </div>
  );
}

export function AdminBangKhungXuong({
  columns = 6,
  rows = 5,
  label = "Đang tải dữ liệu",
  minWidth,
}: {
  columns?: number;
  rows?: number;
  label?: string;
  minWidth?: number;
}) {
  const rowStyle = {
    gridTemplateColumns: `repeat(${columns}, minmax(86px, 1fr))`,
  };
  const tableMinWidth = `${minWidth ?? Math.max(720, columns * 126)}px`;

  return (
    <div
      className="admin-table-skeleton"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">{label}</span>
      <div
        className="admin-table-skeleton__inner"
        aria-hidden="true"
        style={{ minWidth: tableMinWidth }}
      >
        <div
          className="admin-table-skeleton__row admin-table-skeleton__row--heading"
          style={rowStyle}
        >
          {Array.from({ length: columns }, (_, index) => (
            <KhungXuong key={index} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, rowIndex) => (
          <div
            className="admin-table-skeleton__row"
            key={rowIndex}
            style={rowStyle}
          >
            {Array.from({ length: columns }, (_, columnIndex) => (
              <KhungXuong
                className={
                  columnIndex === 0
                    ? "admin-table-skeleton__primary"
                    : columnIndex === columns - 1
                      ? "admin-table-skeleton__action"
                      : ""
                }
                key={columnIndex}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminStatus({ children }: { children: string }) {
  const { t } = useAdminCopy();
  const label = getAdminStatusLabel(children);
  return (
    <span className={`admin-status ${getAdminStatusTone(children)}`}>
      {t(label)}
    </span>
  );
}

function getAdminStatusLabel(value: string) {
  const labels: Record<string, string> = {
    ACTIVE: "Đang hoạt động",
    INACTIVE: "Không hoạt động",
    LOCKED: "Đã khóa",
    DRAFT: "Bản nháp",
    PUBLISHED: "Đã xuất bản",
    PUBLIC: "Công khai",
    INTERNAL: "Nội bộ",
  };

  return labels[value] ?? value;
}

function getAdminStatusTone(value: string) {
  const normalized = value.toLocaleLowerCase("vi");
  if (
    ["đang xử lý", "đang tư vấn", "đang phản hồi", "đang hoàn tiền"].some(
      (key) => normalized.includes(key),
    )
  )
    return "is-processing";
  if (normalized.includes("đang giao")) return "is-shipping";
  if (normalized === "đã đóng") return "is-closed";
  if (
    normalized.startsWith("chờ ") ||
    ["chưa thanh toán", "mới"].some((key) => normalized.includes(key))
  )
    return "is-pending";
  if (normalized.includes("đã thanh toán")) return "is-paid";
  if (normalized.includes("đã hoàn tiền")) return "is-refunded";
  if (
    [
      "inactive",
      "không hoạt động",
      "tạm ẩn",
      "đã hủy",
      "từ chối",
      "locked",
      "đã khóa",
      "ngưng bán",
      "hết hàng",
    ].some((key) => normalized.includes(key))
  )
    return "is-danger";
  if (
    [
      "active",
      "đang hoạt động",
      "đang bán",
      "đã xuất bản",
      "hoàn thành",
      "hoàn tất",
      "đã duyệt",
      "đã phản hồi",
    ].some((key) => normalized.includes(key))
  )
    return "is-success";
  return "is-muted";
}

export interface AdminSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface AdminSelectProps {
  options: AdminSelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  showAllOptions?: boolean;
  searchPlaceholder?: string;
  className?: string;
  menuClassName?: string;
  triggerContent?: ReactNode;
  "aria-label"?: string;
}

export function AdminSelect({
  options,
  value,
  defaultValue,
  onChange,
  name,
  required = false,
  disabled = false,
  showAllOptions = false,
  searchPlaceholder,
  className = "",
  menuClassName = "",
  triggerContent,
  "aria-label": ariaLabel,
}: AdminSelectProps) {
  const isControlled = value !== undefined;
  const fallbackValue = options[0]?.value ?? "";
  const [internalValue, setInternalValue] = useState(
    defaultValue ?? fallbackValue,
  );
  const [isOpen, setIsOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [optionSearch, setOptionSearch] = useState("");
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
    opensAbove: boolean;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const menuId = useId();
  const selectedValue = isControlled ? value : internalValue;
  const selectedOption =
    options.find((option) => option.value === selectedValue) ?? options[0];
  const selectedTone = selectedOption
    ? getAdminStatusTone(selectedOption.label)
    : "is-muted";
  const hasStatusOptions = options.some(
    (option) => getAdminStatusTone(option.label) !== "is-muted",
  );
  const visibleOptions = searchPlaceholder
    ? options.filter(({ label }) => normalizeOptionSearch(label).includes(normalizeOptionSearch(optionSearch)))
    : options;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const minimumWidth = Math.max(rect.width, 180);
    const menuHeightLimit = showAllOptions ? 480 : 280;
    const estimatedMenuHeight = Math.min(
      options.length * 45 + (searchPlaceholder ? 60 : 20),
      menuHeightLimit,
    );
    const positionBelow = Math.max(8, rect.bottom + 6);
    const positionAbove = Math.min(window.innerHeight - 8, rect.top - 6);
    const spaceBelow = window.innerHeight - positionBelow - 8;
    const spaceAbove = positionAbove - 8;
    const opensAbove = spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow;
    setMenuPosition({
      left: Math.max(
        8,
        Math.min(rect.left, window.innerWidth - minimumWidth - 8),
      ),
      top: opensAbove ? positionAbove : positionBelow,
      width: minimumWidth,
      maxHeight: Math.max(0, Math.min(menuHeightLimit, opensAbove ? spaceAbove : spaceBelow)),
      opensAbove,
    });
  }, [options.length, searchPlaceholder, showAllOptions]);

  function openMenu() {
    if (disabled) return;
    if (closeTimerRef.current !== null)
      window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    setIsClosing(false);
    setOptionSearch("");
    setIsOpen(true);
    requestAnimationFrame(updateMenuPosition);
  }

  const closeMenu = useCallback((shouldRestoreFocus = false) => {
    if (!isOpen && !isClosing) return;
    setIsOpen(false);
    setIsClosing(true);
    if (closeTimerRef.current !== null)
      window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setIsClosing(false);
      setMenuPosition(null);
      closeTimerRef.current = null;
    }, 180);
    if (shouldRestoreFocus)
      requestAnimationFrame(() => triggerRef.current?.focus());
  }, [isClosing, isOpen]);

  function selectOption(nextValue: string) {
    if (!isControlled) setInternalValue(nextValue);
    onChange?.(nextValue);
    closeMenu(true);
  }

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null)
        window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnOutsideInteraction = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      )
        closeMenu();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeMenu(true);
    };
    const updatePositionOnViewportScroll = (event: Event) => {
      // The menu itself is scrollable. Recalculating its position for that
      // scroll re-runs the selected-option centering effect and snaps the
      // menu back, which makes a long option list feel locked.
      if (menuRef.current?.contains(event.target as Node)) return;
      updateMenuPosition();
    };
    // `pointerdown` covers modern browsers; the mouse/touch fallbacks also
    // close portal-rendered menus in embedded and older browser contexts.
    document.addEventListener("pointerdown", closeOnOutsideInteraction, true);
    document.addEventListener("mousedown", closeOnOutsideInteraction, true);
    document.addEventListener("touchstart", closeOnOutsideInteraction, true);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updatePositionOnViewportScroll, true);
    return () => {
      document.removeEventListener(
        "pointerdown",
        closeOnOutsideInteraction,
        true,
      );
      document.removeEventListener(
        "mousedown",
        closeOnOutsideInteraction,
        true,
      );
      document.removeEventListener(
        "touchstart",
        closeOnOutsideInteraction,
        true,
      );
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener(
        "scroll",
        updatePositionOnViewportScroll,
        true,
      );
    };
  }, [closeMenu, isOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isOpen || !menuPosition) return;

    if (searchPlaceholder) return;
    const menu = menuRef.current;
    const selectedOption = menu?.querySelector<HTMLElement>(
      '[aria-selected="true"]',
    );
    if (!menu || !selectedOption) return;

    const selectedCenter =
      selectedOption.offsetTop + selectedOption.offsetHeight / 2;
    menu.scrollTop = Math.max(0, selectedCenter - menu.clientHeight / 2);
  }, [isOpen, menuPosition, searchPlaceholder]);

  const menuIsVisible = isOpen && menuPosition !== null;
  useEffect(() => {
    if (menuIsVisible) searchRef.current?.focus();
  }, [menuIsVisible]);

  const optionButtons = visibleOptions.map((option) => {
    const isSelected = option.value === selectedValue;
    const tone = getAdminStatusTone(option.label);
    return (
      <button
        className={`${isSelected ? "is-selected" : ""}${tone !== "is-muted" ? ` is-status ${tone}` : ""}`.trim() || undefined}
        type="button"
        key={option.value}
        role="option"
        aria-selected={isSelected}
        disabled={option.disabled}
        onClick={() => selectOption(option.value)}
      >
        <span>{option.label}</span>
        {isSelected ? <CheckIcon size={16} weight="bold" aria-hidden="true" /> : null}
      </button>
    );
  });

  return (
    <div
      className={`admin-select${hasStatusOptions ? " admin-select--status" : ""} ${className}`}
      ref={rootRef}
    >
      {name ? (
        <input
          type="hidden"
          name={name}
          value={selectedValue}
          required={required}
        />
      ) : null}
      <button
        ref={triggerRef}
        className={`admin-select__trigger${selectedTone !== "is-muted" ? ` is-status ${selectedTone}` : ""}`}
        type="button"
        disabled={disabled || options.length === 0}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
      >
        <span>{triggerContent ?? selectedOption?.label ?? "Chọn giá trị"}</span>
        <CaretDownIcon size={17} weight="bold" aria-hidden="true" />
      </button>
      {(isOpen || isClosing) && typeof document !== "undefined" && menuPosition
        ? createPortal(
            <div
              className={`admin-select__menu${hasStatusOptions ? " admin-select__menu--status" : ""}${showAllOptions ? " admin-select__menu--show-all" : ""}${menuPosition.opensAbove ? " admin-select__menu--above" : ""}${isClosing ? " is-closing" : ""}${menuClassName ? ` ${menuClassName}` : ""}`}
              id={searchPlaceholder ? undefined : menuId}
              ref={menuRef}
              role={searchPlaceholder ? undefined : "listbox"}
              aria-label={searchPlaceholder ? undefined : ariaLabel}
              style={{
                left: menuPosition.left,
                top: menuPosition.top,
                minWidth: menuPosition.width,
                maxHeight: menuPosition.maxHeight,
              }}
            >
              {searchPlaceholder ? (
                <>
                  <input
                    className="admin-select__search"
                    ref={searchRef}
                    type="search"
                    autoComplete="off"
                    value={optionSearch}
                    aria-label={searchPlaceholder}
                    placeholder={searchPlaceholder}
                    onChange={(event) => setOptionSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      const first = visibleOptions.find((option) => !option.disabled);
                      if (first) selectOption(first.value);
                    }}
                  />
                  <div className="admin-select__options" id={menuId} role="listbox" aria-label={ariaLabel}>
                    {optionButtons}
                  </div>
                  {!visibleOptions.length ? <p className="admin-select__no-options" role="status">Không tìm thấy lựa chọn.</p> : null}
                </>
              ) : optionButtons}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function normalizeOptionSearch(value: string) {
  return value.trim().toLocaleLowerCase("vi").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("đ", "d");
}

export function AdminToast({
  message,
  onClose,
  isClosing = false,
}: {
  message: string;
  onClose: () => void;
  isClosing?: boolean;
}) {
  const { t } = useAdminCopy();
  return (
    <div
      className={`admin-toast${isClosing ? " is-closing" : ""}`}
      role="status"
    >
      <CheckCircleIcon size={19} weight="fill" />
      <span>{t(message)}</span>
      <button type="button" onClick={onClose} aria-label={t("Đóng")}>
        <XIcon size={16} />
      </button>
    </div>
  );
}

/** Keeps a modal above the entire admin shell, including the sidebar and top bar. */
export function AdminModalPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

export type AdminEditableRecord = { id: string; [key: string]: unknown };

export interface AdminPermissionGroup {
  label: string;
  permissions: Array<{ value: string; label: string }>;
}

export interface AdminFieldConfig {
  key: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "tel"
    | "number"
    | "password"
    | "textarea"
    | "select"
    | "date"
    | "promotionAudience"
    | "image"
    | "checkbox"
    | "permissions";
  customerOptions?: Array<{ value: string; label: string }>;
  required?: boolean;
  requiredOnCreate?: boolean;
  placeholder?: string;
  suffix?: string;
  /**
   * An optional inline action for a field. The callback receives a setter for
   * that field so a child workflow (for example, creating a role) can return
   * its newly-created value without closing or resetting the editor.
   */
  action?: {
    label: string;
    onClick: (setFieldValue: (value: string) => void) => void;
  };
  permissionGroups?: AdminPermissionGroup[];
  options?: AdminSelectOption[];
  searchPlaceholder?: string;
  helper?: string;
  readOnly?: boolean;
}

function formatAdminDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function parseAdminDate(value: string) {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(`${year}-${month}-${day}T12:00:00`);
  return Number.isNaN(date.getTime()) || date.getDate() !== Number(day) || date.getMonth() + 1 !== Number(month)
    ? null
    : `${year}-${month}-${day}`;
}

function AdminPromotionAudienceField({
  field,
  initialAudience,
  initialCustomerEmail,
}: {
  field: AdminFieldConfig;
  initialAudience: string;
  initialCustomerEmail: string;
}) {
  const [audience, setAudience] = useState(initialAudience);
  const [search, setSearch] = useState("");
  const [customerEmail, setCustomerEmail] = useState(initialCustomerEmail);
  const customers = (field.customerOptions ?? []).filter((customer) =>
    customer.label.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")),
  );

  return (
    <fieldset className="admin-field admin-field--promotion-audience">
      <legend>{field.label}</legend>
      <div className="admin-promotion-audience__options">
        {[
          ["NEW_CUSTOMERS", "Toàn bộ khách hàng mới"],
          ["ALL_CUSTOMERS", "Toàn bộ khách hàng"],
          ["SPECIFIC_CUSTOMERS", "Chọn riêng khách hàng"],
        ].map(([value, label]) => (
          <label key={value}>
            <input name={field.key} type="radio" value={value} checked={audience === value} onChange={() => setAudience(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {audience === "SPECIFIC_CUSTOMERS" ? (
        <div className="admin-promotion-audience__customers">
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm tên hoặc email khách hàng" />
          <input name={`${field.key}CustomerEmail`} type="hidden" value={customerEmail} />
          <div role="listbox" aria-label="Khách hàng nhận ưu đãi">
            {customers.map((customer) => (
              <button key={customer.value} className={customerEmail === customer.value ? "is-selected" : ""} type="button" onClick={() => setCustomerEmail(customer.value)}>{customer.label}</button>
            ))}
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}

function AdminPasswordInput({
  name,
  defaultValue,
  placeholder,
  required,
  readOnly,
}: {
  name: string;
  defaultValue: string;
  placeholder?: string;
  required: boolean;
  readOnly?: boolean;
}) {
  const { t } = useAdminCopy();
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const inputId = useId();

  return (
    <div className="admin-password-input">
      <input
        id={inputId}
        name={name}
        type={isPasswordVisible ? "text" : "password"}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        readOnly={readOnly}
        autoComplete="new-password"
      />
      <button
        className="admin-password-input__toggle"
        type="button"
        aria-controls={inputId}
        aria-pressed={isPasswordVisible}
        aria-label={isPasswordVisible ? t("Ẩn mật khẩu") : t("Hiện mật khẩu")}
        onClick={() => setIsPasswordVisible((isVisible) => !isVisible)}
      >
        {isPasswordVisible ? (
          <EyeIcon size={19} aria-hidden="true" />
        ) : (
          <EyeSlashIcon size={19} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export interface AdminColumnConfig {
  key: string;
  label: string;
  align?: "left" | "center" | "right";
  render?: (record: AdminEditableRecord) => ReactNode;
}

function getAdminColumnClass(column: AdminColumnConfig) {
  const alignment =
    column.align ?? (column.key === "status" ? "center" : "left");
  return [
    `admin-table__cell--${column.key}`,
    alignment === "left" ? "" : `admin-table__cell--${alignment}`,
  ]
    .filter(Boolean)
    .join(" ");
}

interface AdminCollectionManagerProps {
  title: string;
  description: string;
  singularLabel: string;
  rows: AdminEditableRecord[];
  columns: AdminColumnConfig[];
  fields: AdminFieldConfig[];
  onSave: (record: AdminEditableRecord, previous?: AdminEditableRecord) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
  allowCreate?: boolean;
  allowSave?: boolean;
  allowDelete?: boolean;
  canSaveRow?: (row: AdminEditableRecord) => boolean;
  canDeleteRow?: (row: AdminEditableRecord) => boolean;
  deleteDescription?: string;
  renderHeadingAction?: (filteredRows: readonly AdminEditableRecord[]) => ReactNode;
  toolbarEnd?: ReactNode;
  searchPlaceholder?: string;
  addLabel?: string;
  readOnly?: boolean;
  tableClassName?: string;
}

export function AdminCollectionManager({
  title,
  description,
  singularLabel,
  rows,
  columns,
  fields,
  onSave,
  onDelete,
  allowCreate = true,
  allowSave = true,
  allowDelete = true,
  canSaveRow,
  canDeleteRow,
  deleteDescription,
  renderHeadingAction,
  toolbarEnd,
  searchPlaceholder = "Tìm kiếm...",
  addLabel,
  readOnly = false,
  tableClassName = "",
}: AdminCollectionManagerProps) {
  const { t, language } = useAdminCopy();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<AdminEditableRecord | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isEditorClosing, setIsEditorClosing] = useState(false);
  const [deleting, setDeleting] = useState<AdminEditableRecord | null>(null);
  const [isDeleteDialogClosing, setIsDeleteDialogClosing] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [fieldOverrides, setFieldOverrides] = useState<Record<string, string>>(
    {},
  );
  const [inlineStatusError, setInlineStatusError] = useState<string | null>(
    null,
  );
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const editorCloseTimerRef = useRef<number | null>(null);
  const deleteCloseTimerRef = useRef<number | null>(null);
  const canSaveEditor = allowSave && (!editing || (canSaveRow?.(editing) ?? true));

  const inlineStatusField = fields.find(
    (field) =>
      field.key === "status" &&
      field.type === "select" &&
      !field.readOnly &&
      (field.options?.length ?? 0) > 0,
  );

  const filteredRows = useMemo(() => {
    const value = search.trim().toLocaleLowerCase("vi");
    if (!value) return rows;
    return rows.filter((row) =>
      Object.values(row).some((item) =>
        String(item ?? "")
          .toLocaleLowerCase("vi")
          .includes(value),
      ),
    );
  }, [rows, search]);

  const translatedFields = fields.map((field) => ({
    ...field,
    label: t(field.label),
    placeholder: field.placeholder ? t(field.placeholder) : undefined,
    helper: field.helper ? t(field.helper) : undefined,
    options: field.options?.map((option) => ({
      ...option,
      label: t(option.label),
    })),
    permissionGroups: field.permissionGroups?.map((group) => ({
      ...group,
      label: t(group.label),
      permissions: group.permissions.map((permission) => ({
        ...permission,
        label: t(permission.label),
      })),
    })),
  }));

  function openEditor(record?: AdminEditableRecord) {
    if (editorCloseTimerRef.current !== null)
      window.clearTimeout(editorCloseTimerRef.current);
    editorCloseTimerRef.current = null;
    setIsEditorClosing(false);
    setEditing(record ?? null);
    setEditorError(null);
    setFieldOverrides({});
    setDialogOpen(true);
  }

  function closeEditor() {
    if (!dialogOpen && !isEditorClosing) return;
    setDialogOpen(false);
    setIsEditorClosing(true);
    if (editorCloseTimerRef.current !== null)
      window.clearTimeout(editorCloseTimerRef.current);
    editorCloseTimerRef.current = window.setTimeout(() => {
      setIsEditorClosing(false);
      setEditing(null);
      setEditorError(null);
      setFieldOverrides({});
      editorCloseTimerRef.current = null;
    }, 190);
  }

  function requestDelete(record: AdminEditableRecord) {
    if (deleteCloseTimerRef.current !== null)
      window.clearTimeout(deleteCloseTimerRef.current);
    deleteCloseTimerRef.current = null;
    setIsDeleteDialogClosing(false);
    setDeleteError(null);
    setDeleting(record);
  }

  function finishClosingDeleteDialog() {
    setIsDeleteDialogClosing(true);
    if (deleteCloseTimerRef.current !== null)
      window.clearTimeout(deleteCloseTimerRef.current);
    deleteCloseTimerRef.current = window.setTimeout(() => {
      setIsDeleteDialogClosing(false);
      setDeleting(null);
      setDeleteError(null);
      deleteCloseTimerRef.current = null;
    }, 190);
  }

  function closeDeleteDialog() {
    if (isDeleting || (!deleting && !isDeleteDialogClosing)) return;
    finishClosingDeleteDialog();
  }

  useEffect(
    () => () => {
      if (editorCloseTimerRef.current !== null)
        window.clearTimeout(editorCloseTimerRef.current);
      if (deleteCloseTimerRef.current !== null)
        window.clearTimeout(deleteCloseTimerRef.current);
    },
    [],
  );

  async function confirmDelete() {
    if (!deleting || isDeleting) return;

    setDeleteError(null);
    setIsDeleting(true);
    try {
      await onDelete(deleting.id);
      finishClosingDeleteDialog();
    } catch (error) {
      setDeleteError(
        getLocalizedAdminError(error, language, t("Không thể xóa dữ liệu.")),
      );
    } finally {
      setIsDeleting(false);
    }
  }

  async function updateInlineStatus(
    record: AdminEditableRecord,
    status: string,
  ) {
    if (
      !inlineStatusField ||
      String(record.status ?? "") === status ||
      updatingStatusId
    )
      return;

    setInlineStatusError(null);
    setUpdatingStatusId(record.id);
    try {
      await onSave({ ...record, status }, record);
    } catch (error) {
      setInlineStatusError(
        getLocalizedAdminError(
          error,
          language,
          t("Không thể cập nhật trạng thái."),
        ),
      );
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSaveEditor) return;
    const formData = new FormData(event.currentTarget);
    const next: AdminEditableRecord = {
      ...(editing ?? {}),
      id:
        editing?.id ||
        createAdminId(
          singularLabel.toLocaleLowerCase("vi").replaceAll(" ", "-"),
        ),
    };

    for (const field of fields) {
      if (field.type === "image") continue;
      if (field.type === "promotionAudience") {
        next[field.key] = formData.get(field.key) || "ALL_CUSTOMERS";
        next.specificCustomerEmail = String(
          formData.get(`${field.key}CustomerEmail`) ?? "",
        );
        continue;
      }
      if (field.type === "checkbox") {
        next[field.key] = formData.get(field.key) === "on";
        continue;
      }
      if (field.type === "permissions") {
        next[field.key] = formData.getAll(field.key).map(String);
        continue;
      }
      const rawValue = String(formData.get(field.key) ?? "");
      const value = field.suffix
        ? `${rawValue.trim().split("@")[0]}${field.suffix}`
        : rawValue;
      if (field.type === "date") {
        const parsed = parseAdminDate(value);
        if (!parsed) {
          setEditorError(`${field.label} phải theo định dạng ngày/tháng/năm.`);
          return;
        }
        next[field.key] = parsed;
        continue;
      }
      next[field.key] = field.type === "number" ? Number(value) : value;
    }

    const missingImage = fields.find(
      (field) => field.type === "image" && field.required && !next[field.key],
    );
    if (missingImage) {
      setEditorError(
        `Vui lòng tải ${missingImage.label.toLocaleLowerCase("vi")}.`,
      );
      return;
    }

    try {
      await onSave(next, editing ?? undefined);
      closeEditor();
    } catch (error) {
      setEditorError(
        getLocalizedAdminError(error, language, t("Không thể lưu dữ liệu.")),
      );
    }
  }

  return (
    <>
      <AdminPageHeading
        title={title}
        description={description}
        action={
          !readOnly && allowCreate ? (
            <button
              className="admin-button admin-button--primary"
              type="button"
              onClick={() => openEditor()}
            >
              <PlusIcon size={17} weight="bold" />{" "}
              {addLabel ? t(addLabel) : `${t("Thêm")} ${t(singularLabel)}`}
            </button>
          ) : (
            renderHeadingAction?.(filteredRows)
          )
        }
      />

      <section
        className="admin-searchable-workspace"
        aria-label={`${t("Danh sách")} ${t(singularLabel)}`}
      >
        <AdminPanel className={toolbarEnd ? "admin-toolbar admin-toolbar--with-end" : "admin-toolbar"}>
          <label>
            <MagnifyingGlassIcon size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t(searchPlaceholder)}
            />
          </label>
          {toolbarEnd}
        </AdminPanel>

        {inlineStatusError ? (
          <p className="admin-form-error" role="alert">
            {inlineStatusError}
          </p>
        ) : null}

        <AdminPanel className="admin-table-panel admin-searchable-table-panel">
          <div className="admin-table-wrap admin-searchable-table-wrap">
            <table
              className={`admin-table admin-table--sticky-heading ${tableClassName}`.trim()}
            >
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th
                      className={getAdminColumnClass(column)}
                      key={column.key}
                      scope="col"
                    >
                      {t(column.label)}
                    </th>
                  ))}
                  {!readOnly ? (
                    <th className="admin-table__cell--actions" scope="col">
                      {t("Thao tác")}
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.id}>
                    {columns.map((column) => (
                      <td
                        className={getAdminColumnClass(column)}
                        key={column.key}
                      >
                        {column.key === "status" &&
                        inlineStatusField &&
                        (canSaveRow?.(row) ?? true) &&
                        !readOnly ? (
                          <AdminSelect
                            className="admin-inline-select"
                            value={String(row.status ?? "")}
                            onChange={(status) =>
                              void updateInlineStatus(row, status)
                            }
                            options={inlineStatusField.options ?? []}
                            disabled={updatingStatusId === row.id}
                            aria-label={`${t("Cập nhật trạng thái")} ${String(row.name ?? row.title ?? row.id)}`}
                          />
                        ) : column.render ? (
                          column.render(row)
                        ) : (
                          String(row[column.key] ?? "")
                        )}
                      </td>
                    ))}
                    {!readOnly ? (
                      <td className="admin-table__cell--actions">
                        <div className="admin-row-actions">
                          <button
                            type="button"
                            onClick={() => openEditor(row)}
                            aria-label={`${t(allowSave && (canSaveRow?.(row) ?? true) ? "Sửa" : "Xem")} ${t(singularLabel)}`}
                          >
                            <PencilSimpleIcon size={17} />
                          </button>
                          {allowDelete && (canDeleteRow?.(row) ?? true) ? (
                            <button
                              type="button"
                              className="is-danger"
                              onClick={() => requestDelete(row)}
                              aria-label={`${t("Xóa")} ${t(singularLabel)}`}
                            >
                              <TrashIcon size={17} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredRows.length === 0 ? (
              <div className="admin-empty">
                <PackageIcon size={30} />
                <p>{t("Chưa có dữ liệu phù hợp.")}</p>
              </div>
            ) : null}
          </div>
        </AdminPanel>
      </section>

      {dialogOpen || isEditorClosing ? (
        <AdminModalPortal>
          <div
            className={`admin-dialog-backdrop${isEditorClosing ? " is-closing" : ""}`}
            role="presentation"
            onMouseDown={closeEditor}
          >
            <section
              className={`admin-dialog${isEditorClosing ? " is-closing" : ""}`}
              role="dialog"
              aria-modal={dialogOpen}
              aria-labelledby="admin-editor-title"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <header>
                <div>
                  <h2 id="admin-editor-title">
                    {editing
                      ? `${t(canSaveEditor ? "Cập nhật" : "Xem")} ${t(singularLabel)}`
                      : `${t("Thêm")} ${t(singularLabel)}`}
                  </h2>
                  {canSaveEditor ? <p>{t("Dữ liệu được lưu ngay sau khi xác nhận.")}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label={t("Đóng")}
                >
                  <XIcon size={19} />
                </button>
              </header>
              <form onSubmit={submit}>
                <div className="admin-dialog__body">
                  {editorError ? (
                    <p className="admin-form-error" role="alert">
                      {editorError}
                    </p>
                  ) : null}
                  {translatedFields.map((field) => {
                    const savedValue = String(editing?.[field.key] ?? "");
                    const initialValue = field.suffix
                      ? savedValue.split("@")[0]
                      : savedValue;
                    if (field.type === "image") {
                      return (
                        <AdminImageUpload
                          key={field.key}
                          id={`admin-field-${field.key}`}
                          label={field.label}
                          value={String(initialValue ?? "")}
                          onChange={(value) =>
                            setEditing((current) => ({
                              ...(current ?? { id: "" }),
                              [field.key]: value,
                            }))
                          }
                          helper={field.helper}
                          required={field.required}
                        />
                      );
                    }
                    if (field.type === "checkbox") {
                      return (
                        <label className="admin-check-field" key={field.key}>
                          <input
                            name={field.key}
                            type="checkbox"
                            defaultChecked={Boolean(initialValue)}
                          />
                          <span>{field.label}</span>
                        </label>
                      );
                    }
                    if (field.type === "promotionAudience") {
                      return <AdminPromotionAudienceField key={field.key} field={field} initialAudience={String(initialValue || "ALL_CUSTOMERS")} initialCustomerEmail={String(editing?.specificCustomerEmail ?? "")} />;
                    }
                    if (field.type === "permissions") {
                      const rawPermissions = editing?.[field.key];
                      const selected = new Set(
                        Array.isArray(rawPermissions)
                          ? rawPermissions.map(String)
                          : [],
                      );
                      return (
                        <section
                          className="admin-field admin-field--permissions"
                          key={field.key}
                        >
                          <span>
                            {field.label}
                            {field.required ? <b>*</b> : null}
                          </span>
                          <div className="admin-permission-groups">
                            {field.permissionGroups?.map((group) => (
                              <fieldset key={group.label}>
                                <legend>{group.label}</legend>
                                <div>
                                  {group.permissions.map((permission) => (
                                    <label
                                      className="admin-checkbox"
                                      key={permission.value}
                                    >
                                      <input
                                        name={field.key}
                                        type="checkbox"
                                        value={permission.value}
                                        defaultChecked={selected.has(
                                          permission.value,
                                        )}
                                      />
                                      <span>{permission.label}</span>
                                    </label>
                                  ))}
                                </div>
                              </fieldset>
                            ))}
                          </div>
                          {field.helper ? <small>{field.helper}</small> : null}
                        </section>
                      );
                    }
                    return (
                      <label className="admin-field" key={field.key}>
                        <span>
                          {field.label}
                          {field.required ||
                          (field.requiredOnCreate && !editing) ? (
                            <b>*</b>
                          ) : null}
                        </span>
                        {field.type === "textarea" ? (
                          <textarea
                            name={field.key}
                            defaultValue={String(initialValue ?? "")}
                            placeholder={field.placeholder}
                            required={
                              field.required ||
                              (field.requiredOnCreate && !editing)
                            }
                            readOnly={field.readOnly}
                          />
                        ) : field.type === "select" ? (
                          <AdminSelect
                            key={`${field.key}-${String(initialValue ?? field.options?.[0]?.value ?? "")}`}
                            name={field.key}
                            value={fieldOverrides[field.key]}
                            onChange={(value) =>
                              setFieldOverrides((current) => ({
                                ...current,
                                [field.key]: value,
                              }))
                            }
                            defaultValue={String(
                              initialValue ?? field.options?.[0]?.value ?? "",
                            )}
                            options={field.options ?? []}
                            searchPlaceholder={field.searchPlaceholder}
                            required={Boolean(
                              field.required ||
                              (field.requiredOnCreate && !editing),
                            )}
                            disabled={field.readOnly || !canSaveEditor}
                            aria-label={field.label}
                          />
                        ) : field.type === "password" ? (
                          <AdminPasswordInput
                            name={field.key}
                            defaultValue={String(initialValue ?? "")}
                            placeholder={field.placeholder}
                            required={Boolean(
                              field.required ||
                              (field.requiredOnCreate && !editing),
                            )}
                            readOnly={field.readOnly}
                          />
                        ) : field.suffix ? (
                          <div className="admin-input-suffix">
                            <input
                              name={field.key}
                              type="text"
                              defaultValue={initialValue}
                              placeholder={field.placeholder}
                              required={
                                field.required ||
                                (field.requiredOnCreate && !editing)
                              }
                              readOnly={field.readOnly}
                            />
                            <span>{field.suffix}</span>
                          </div>
                        ) : (
                          <input
                            name={field.key}
                            type={field.type === "date" ? "text" : field.type ?? "text"}
                            defaultValue={field.type === "date" ? formatAdminDate(String(initialValue ?? "")) : initialValue}
                            placeholder={field.type === "date" ? "dd/mm/yyyy" : field.placeholder}
                            inputMode={field.type === "date" ? "numeric" : undefined}
                            required={
                              field.required ||
                              (field.requiredOnCreate && !editing)
                            }
                            readOnly={field.readOnly}
                          />
                        )}
                        {field.helper ? <small>{field.helper}</small> : null}
                        {field.action ? (
                          <button
                            className="admin-field__action"
                            type="button"
                            onClick={() =>
                              field.action?.onClick((value) =>
                                setFieldOverrides((current) => ({
                                  ...current,
                                  [field.key]: value,
                                })),
                              )
                            }
                          >
                            <PlusIcon size={15} weight="bold" />{" "}
                            {field.action.label}
                          </button>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
                <footer>
                  <button
                    className="admin-button"
                    type="button"
                    onClick={closeEditor}
                  >
                    {t(canSaveEditor ? "Hủy" : "Đóng")}
                  </button>
                  {canSaveEditor ? (
                  <button
                    className="admin-button admin-button--primary"
                    type="submit"
                  >
                    {t("Lưu thay đổi")}
                  </button>
                  ) : null}
                </footer>
              </form>
            </section>
          </div>
        </AdminModalPortal>
      ) : null}

      {deleting ? (
        <AdminModalPortal>
          <div
            className={`admin-dialog-backdrop${isDeleteDialogClosing ? " is-closing" : ""}`}
            role="presentation"
            onMouseDown={closeDeleteDialog}
          >
            <section
              className={`admin-dialog admin-dialog--confirm${isDeleteDialogClosing ? " is-closing" : ""}`}
              role="alertdialog"
              aria-modal={!isDeleteDialogClosing}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <header>
                <div>
                  <h2>
                    {t("Xóa")} {t(singularLabel)}?
                  </h2>
                  <p>
                    {t(
                      deleteDescription ??
                        "Dữ liệu này sẽ bị gỡ khỏi bản quản trị cục bộ.",
                    )}
                  </p>
                </div>
              </header>
              {deleteError ? (
                <p className="admin-form-error" role="alert">
                  {deleteError}
                </p>
              ) : null}
              <footer>
                <button
                  className="admin-button"
                  type="button"
                  disabled={isDeleting}
                  onClick={closeDeleteDialog}
                >
                  {t("Giữ lại")}
                </button>
                <button
                  className="admin-button admin-button--danger"
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void confirmDelete()}
                >
                  {isDeleting ? t("Đang xóa...") : t("Xóa dữ liệu")}
                </button>
              </footer>
            </section>
          </div>
        </AdminModalPortal>
      ) : null}
    </>
  );
}
