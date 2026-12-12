/*
 * Vai trò: Layout website công khai: header, footer, toast, action nổi và vùng render route.
 */
import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { CartToast } from '../components/cart/ThongBaoGioHang'
import { FloatingActions } from '../components/common/FloatingActions'
import { LanguageWelcomeDialog } from '../components/common/ChonNgonNguDialog'
import { PullToRefresh } from '../components/common/PullToRefresh'
import { SiteFooter } from '../components/layout/ChanTrang'
import { SiteHeader } from '../components/layout/DauTrang'
import { SiteSeo } from '../components/common/SiteSeo'
import { TrangDangTaiRoute } from '../components/common/TrangDangTaiRoute'
import { CartProvider } from '../../controllers/state/CartProvider'
import { ComparisonProvider } from '../../controllers/state/ComparisonContext'
import { ComparisonTray } from '../components/product/ComparisonControls'
import { routeBanners } from '../../models/assets/banner-images'

export function AppLayout() {
  const { pathname } = useLocation()
  const isHomePage = pathname === '/'
  const isAccountPage = pathname === '/tai-khoan'
  const isCartPage = pathname === '/gio-hang'
  const isComparisonPage = pathname === '/so-sanh'
  const isProductDetailPage = /^\/products\/[^/]+$/.test(pathname)
  const hasStaticHero = !isHomePage && Object.hasOwn(routeBanners, pathname)
  const isHeroPage = hasStaticHero || isProductDetailPage
  // Showroom is a short, single-banner page with the footer near the hero.
  const reserveViewport = hasStaticHero && pathname !== '/he-thong-showroom'
  const shellClassName = [
    'app-shell',
    'app-shell--site',
    isHomePage ? 'app-shell--home' : '',
    isAccountPage ? 'app-shell--account' : '',
    isCartPage ? 'app-shell--cart' : '',
    isComparisonPage ? 'app-shell--comparison' : '',
    isHeroPage ? 'app-shell--hero' : '',
    isProductDetailPage ? 'app-shell--product-detail' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <CartProvider>
      <ComparisonProvider>
      <div className={shellClassName}>
        <SiteSeo />
        <PullToRefresh />
        <SiteHeader />
        <div className="site-main">
          <Suspense fallback={<TrangDangTaiRoute reserveViewport={reserveViewport} />}>
            <Outlet />
          </Suspense>
        </div>
        <SiteFooter />
        <CartToast />
        <FloatingActions />
        <ComparisonTray />
        <LanguageWelcomeDialog />
        <div id="site-toast-root" />
        <div id="site-modal-root" />
      </div>
      </ComparisonProvider>
    </CartProvider>
  )
}
