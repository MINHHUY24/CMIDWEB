import { useLanguage } from '../../../controllers/state/NgonNguContext'
import { TrangDangTaiKhungXuong } from './KhungXuong'

export function TrangDangTaiRoute({ reserveViewport = false }: { reserveViewport?: boolean }) {
  const { language } = useLanguage()
  return (
    <TrangDangTaiKhungXuong label={language === 'en' ? 'Loading page' : 'Đang tải trang'}>
      <div style={{ minHeight: reserveViewport ? '100dvh' : '50vh' }} aria-hidden="true" />
    </TrangDangTaiKhungXuong>
  )
}
