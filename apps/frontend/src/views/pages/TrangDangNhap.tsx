/*
 * Vai trò: Trang Google Sign-In của khách hàng và trạng thái phục hồi phiên.
 */
/* State lỗi, điều hướng sau login, View trạng thái và Context xác thực/ngôn ngữ. */
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { TrangThaiPhienDangNhap } from "../components/common/TrangThaiPhienDangNhap";
import { useCart } from "../../controllers/state/GioHangContext";
import { useLanguage } from "../../controllers/state/NgonNguContext";
import { useUser } from "../../controllers/state/NguoiDungContext";
import { cancelGoogleOneTap, prepareGoogleSignIn } from "../../controllers/state/NguoiDungProvider";

/* State route được trang cần bảo vệ truyền vào để quay lại đúng điểm đến sau login. */
interface LoginLocationState {
  from?: string;
}

/* View đăng nhập Google: chờ khôi phục session, redirect nếu đã login hoặc hiển thị form. */
export function TrangDangNhapPage() {
  /* Đọc session và xác định địa chỉ quay về an toàn với fallback tài khoản. */
  const { content } = useLanguage();
  const { user, isAuthLoading, isSigningIn, signInWithGoogle } = useUser();
  const { moveGuestCartToAccount } = useCart();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [googleReady, setGoogleReady] = useState(false);
  const requestGoogleCodeRef = useRef<(() => void) | null>(null);
  const destination =
    (location.state as LoginLocationState | null)?.from ?? "/tai-khoan";

  const loginPendingRef = useRef(false);
  const onCredentialRef = useRef<(credential: string, type: "code" | "id_token") => void>(() => {});
  onCredentialRef.current = (credential, type) => {
    if (loginPendingRef.current) return;
    loginPendingRef.current = true;
    setError(null);
    void signInWithGoogle(credential, type).then((authenticatedUser) => {
      moveGuestCartToAccount(authenticatedUser.id);
      navigate(destination, { replace: true });
    }).catch((caughtError: unknown) => {
      setError(caughtError instanceof Error ? caughtError.message : "Không thể đăng nhập. Vui lòng thử lại.");
    }).finally(() => { loginPendingRef.current = false; });
  };

  useEffect(() => {
    if (isAuthLoading || user) return undefined;
    let active = true;
    void prepareGoogleSignIn(
      (code) => onCredentialRef.current(code, "code"),
      (credential) => onCredentialRef.current(credential, "id_token"),
      (message) => setError(message),
      () => active,
    ).then((requestCode) => {
      if (active && requestCode) {
        requestGoogleCodeRef.current = requestCode;
        setGoogleReady(true);
      }
    }).catch((caughtError: unknown) => {
      if (active) setError(caughtError instanceof Error ? caughtError.message : "Không thể tải nút Google. Vui lòng thử lại.");
    });
    return () => { active = false; cancelGoogleOneTap(); requestGoogleCodeRef.current = null; };
  }, [isAuthLoading, user]);

  /* Không render form trước khi biết chắc session cũ có còn hợp lệ không. */
  if (isAuthLoading) {
    return (
      <TrangThaiPhienDangNhap
        message={content.auth.restoringSession}
        variant="login"
      />
    );
  }

  /* Khách đã đăng nhập không nên ở lại trang login. */
  if (user) {
    return <Navigate to={destination} replace />;
  }

  /* JSX gồm lời chào thương hiệu, nút Google và vùng báo lỗi có trợ năng. */
  return (
    <main className="auth-page">
      <div className="auth-page__shell">
        <section className="auth-page__intro" aria-labelledby="login-title">
          <h1 id="login-title">{content.auth.loginWelcome}</h1>
          <p>{content.auth.loginDescription}</p>
          <span className="auth-page__accent" aria-hidden="true" />
        </section>

        <section className="auth-card" aria-labelledby="auth-card-title">
          <h2 id="auth-card-title" className="sr-only">
            {content.auth.loginTitle}
          </h2>
          <button
            type="button"
            className="auth-google-button"
            disabled={!googleReady || isSigningIn}
            onClick={() => { setError(null); requestGoogleCodeRef.current?.(); }}
          >
            <img className="auth-google-button__mark" src="/google-g.svg" alt="" aria-hidden="true" />
            <span>{isSigningIn ? content.auth.signingIn : content.auth.googleButton}</span>
          </button>

          {error ? (
            <p className="auth-card__error" role="alert">
              {error}
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}
