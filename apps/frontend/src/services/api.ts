/*
 * Vai trò: HTTP client dùng chung; gắn base URL/header/token, parse lỗi và cung cấp `ApiError`.
 */
/* Token đang dùng và cơ chế refresh được Provider đăng ký theo từng scope. */
import {
  getAccessToken,
  refreshAccessToken,
  type AuthTokenScope,
} from "./auth-token";

/* Base URL chỉ có ở biến môi trường để không hard-code server trong source. */
const apiUrl = import.meta.env.VITE_API_URL;

export function getApiBaseUrl(path: string): string | undefined {
  if (
    import.meta.env.PROD &&
    typeof window !== "undefined" &&
    window.location.hostname.endsWith(".vercel.app") &&
    (path.startsWith("/auth/") || path === "/admin/events" || path === "/admin/helpdesk/events" || path === "/inquiries/admin/events") &&
    apiUrl?.replace(/\/$/, "") === "https://cmidweb.onrender.com/api"
  ) {
    return "/api";
  }
  return apiUrl;
}

/* Lỗi chuẩn hoá để View/Controller có thể đọc message và HTTP status. */
export class ApiError extends Error {
  public readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/* Mở rộng RequestInit bằng tuỳ chọn bỏ token hoặc chọn scope khách/Admin. */
type ApiFetchOptions = RequestInit & {
  skipAuth?: boolean;
  authScope?: AuthTokenScope;
  timeoutMs?: number;
  dedupe?: boolean;
};

const pendingReads = new Map<string, Promise<unknown>>();

/* Ghép base URL với path và báo lỗi cấu hình sớm nếu thiếu biến môi trường. */
function getApiUrl(path: string): string {
  const base = getApiBaseUrl(path);
  if (!base) {
    throw new ApiError("Thiếu biến môi trường VITE_API_URL.");
  }

  const baseUrl = base.replace(/\/$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  return `${baseUrl}${normalizedPath}`;
}

/* Ưu tiên thông báo backend; có fallback rõ ràng cho lỗi upload và HTTP chung. */
function getErrorMessage(payload: unknown, status: number): string {
  if (status === 413) {
    return "Dữ liệu gửi lên vượt giới hạn máy chủ. Hãy giảm dung lượng ảnh hoặc số ảnh rồi thử lại.";
  }

  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const { message } = payload;

    if (typeof message === "string") {
      return message;
    }

    if (
      Array.isArray(message) &&
      message.every((item) => typeof item === "string")
    ) {
      return message.join(", ");
    }
  }

  if (status === 401) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (status === 403) return "Bạn không có quyền truy cập dữ liệu này.";
  if (status === 429 || status === 503) return "Máy chủ đang bận. Vui lòng thử lại sau.";
  return `Yêu cầu API thất bại (${status}).`;
}

/* HTTP client trung tâm: gắn auth, tự refresh token một lần, parse response và chuẩn hoá lỗi. */
export function apiFetch<T>(
  path: string,
  options?: ApiFetchOptions,
): Promise<T> {
  const { dedupe, ...requestOptions } = options ?? {};
  if (!dedupe || requestOptions.signal || requestOptions.headers || requestOptions.method && requestOptions.method !== "GET") {
    return sendApiRequest<T>(path, requestOptions);
  }
  const { authScope = "customer", skipAuth, cache, credentials, timeoutMs } = requestOptions;
  const key = JSON.stringify([path, authScope, skipAuth, getAccessToken(authScope), cache, credentials, timeoutMs]);
  const pending = pendingReads.get(key);
  if (pending) return pending as Promise<T>;
  const request = sendApiRequest<T>(path, requestOptions).finally(() => pendingReads.delete(key));
  pendingReads.set(key, request);
  return request;
}

async function sendApiRequest<T>(path: string, options: Omit<ApiFetchOptions, "dedupe">): Promise<T> {
  let response: Response;

  /* Tách tuỳ chọn nội bộ ra khỏi RequestInit sẽ truyền nguyên vẹn vào `fetch`. */
  const {
    skipAuth = false,
    authScope = "customer",
    timeoutMs,
    signal: callerSignal,
    ...requestOptions
  } = options;
  const accessToken = skipAuth ? null : getAccessToken(authScope);
  const requestUrl = getApiUrl(path);
  const method = requestOptions.method?.toUpperCase() ?? "GET";
  const safeRead = method === "GET" || method === "HEAD";
  const deadline = new AbortController();
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => deadline.abort(), timeoutMs ?? (safeRead ? 15_000 : 45_000));

  /* Tạo request với header mặc định nhưng không ghi đè header caller đã truyền. */
  const sendRequest = async (token: string | null) => {
    const providedHeaders = toHeaderRecord(requestOptions.headers);
    const headerNames = new Set(
      Object.keys(providedHeaders).map((name) =>
        name.toLocaleLowerCase("en-US"),
      ),
    );
    const headers = {
      ...(headerNames.has("accept") ? {} : { Accept: "application/json" }),
      ...(token && !headerNames.has("authorization")
        ? { Authorization: "Bearer " + token }
        : {}),
      ...providedHeaders,
    };

    return fetch(requestUrl, {
      ...requestOptions,
      signal,
      credentials: requestOptions.credentials ?? "include",
      headers,
    });
  };

  /* Gửi request ban đầu; nếu token memory đã hết hạn thì refresh một lần rồi gửi lại. */
  try {
    response = await sendRequest(accessToken);

    /* Access token chỉ sống trong memory; refresh cookie HttpOnly giữ tab mở lâu vẫn dùng được. */
    if (response.status === 401 && !skipAuth && accessToken && getAccessToken(authScope) === accessToken) {
      const refreshedAccessToken = await untilAborted(refreshAccessToken(authScope), signal).catch(
        () => null,
      );
      signal.throwIfAborted();
      if (refreshedAccessToken && getAccessToken(authScope) === refreshedAccessToken) {
        response = await sendRequest(refreshedAccessToken);
      }
    }

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        // Keep the HTTP status when a proxy returns a non-JSON error.
      }
      throw new ApiError(getErrorMessage(payload, response.status), response.status);
    }

    if (response.status === 204 || method === "HEAD" || response.headers.get("content-length") === "0") return undefined as T;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new ApiError("Máy chủ trả về định dạng dữ liệu không hợp lệ.", 502);
    }
    return (await response.json()) as T;
  } catch (error) {
    if (deadline.signal.aborted) {
      throw new ApiError(safeRead
        ? "Yêu cầu tải dữ liệu quá thời gian chờ. Vui lòng thử lại."
        : "Chưa nhận được kết quả. Hãy kiểm tra trạng thái trước khi thực hiện lại.", 408);
    }
    if (callerSignal?.aborted || error instanceof ApiError) throw error;
    throw new ApiError("Không thể kết nối đến máy chủ API.");
  } finally {
    clearTimeout(timer);
  }
}

function untilAborted<T>(request: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    void request.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/* Chuẩn hoá mọi dạng HeadersInit thành object để merge header không mất dữ liệu. */
function toHeaderRecord(
  headers: HeadersInit | undefined,
): Record<string, string> {
  if (!headers) return {};
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  if (headers instanceof Headers) {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => { record[key] = value; });
    return record;
  }
  return { ...headers };
}
