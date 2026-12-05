// Keep published v1 files immutable. Use a new versioned path when replacing an image.
export const bannerDirectory = '/images/hero/v1'

export const routeBanners = {
  '/': 'noi-that-phong-khach-cao-cap',
  '/products': 'hero-san-pham-cmid',
  '/du-an': 'hero-du-an-cmid',
  '/ve-cmid': 'hero-ve-cmid',
  '/tin-tuc-su-kien': 'hero-tin-tuc-cmid',
  '/lien-he': 'hero-lien-he-cmid',
  '/he-thong-showroom': 'hero-showroom-cmid',
  '/giai-phap': 'hero-giai-phap-cmid',
  '/dich-vu': 'hero-dich-vu-cmid',
} as const

type RouteBanner = (typeof routeBanners)[keyof typeof routeBanners]
export type BannerName = RouteBanner | 'khong-gian-trung-bay-vat-lieu' | 'mo-hinh-khong-gian-3d'

export function getBannerImage(name: BannerName) {
  const isShowroom = name === 'khong-gian-trung-bay-vat-lieu'
  const width = isShowroom ? 1536 : 1672
  const height = isShowroom ? 1024 : 941
  // The taller home hero crops further into the image on portrait screens.
  const mobileSlotWidth = name === routeBanners['/'] ? 640 : 480
  const url = (size: number) => `${bannerDirectory}/${name}-${size}.webp`
  return {
    sizes: `(max-width: 600px) ${mobileSlotWidth}px, 100vw`,
    srcSet: [960, 1280, width].map((size) => `${url(size)} ${size}w`).join(', '),
    src: url(width),
    width,
    height,
  }
}
