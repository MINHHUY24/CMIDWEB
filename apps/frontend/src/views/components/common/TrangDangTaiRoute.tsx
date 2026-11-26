import { useLanguage } from '../../../controllers/state/NgonNguContext'
import { TrangDangTaiKhungXuong } from './KhungXuong'

export function TrangDangTaiRoute() {
  const { language } = useLanguage()
  return (
    <TrangDangTaiKhungXuong label={language === 'en' ? 'Loading page' : 'Đang tải trang'}>
      <div style={{ minHeight: '50vh' }} aria-hidden="true" />
    </TrangDangTaiKhungXuong>
  )
}
