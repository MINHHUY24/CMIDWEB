import type { Product } from '../product'
import type { EstimateRoom } from './estimate-draft'

// Catalogue currently has categories but no explicit per-room applicability.
// General construction materials remain available in every standard room.
const commonCategories = ['xi-mang', 'be-tong', 'gach', 'son', 'chong-tham', 'da-tu-nhien', 'cua', 'phu-kien', 'tran', 'vach']
const roomCategories: Record<string, string[]> = {
  living: ['noi-that-phong-khach'], bedroom: ['noi-that-phong-ngu'],
  kitchen: ['noi-that-phong-an', 'noi-that-nha-bep', 'thiet-bi-nha-bep'],
  dining: ['noi-that-phong-an', 'noi-that-nha-bep'],
  bathroom: ['thiet-bi-ve-sinh', 'noi-that-phong-tam'],
  office: ['noi-that-van-phong'], outdoor: ['noi-that-ngoai-troi', 'noi-that-san-vuon'],
}
const roomTerms: Record<string, string[]> = {
  living: ['phong khach', 'sofa', 'ke tivi', 'ke tv', 'ban tra'],
  bedroom: ['phong ngu', 'giuong', 'tu dau giuong', 'tu quan ao'],
  kitchen: ['nha bep', 'phong bep', 'bep', 'bon rua', 'chau rua', 'ban an', 'ghe an'],
  dining: ['phong an', 'ban an', 'ghe an', 'sideboard'],
  bathroom: ['phong tam', 've sinh', 'lavabo', 'voi sen', 'bon tam', 'bon cau', 'bidet'],
  office: ['van phong', 'ban lam viec', 'tu ho so', 'ghe cong thai hoc'],
  outdoor: ['ban cong', 'ngoai troi', 'san vuon'],
}
function normalize(value: string) { return value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim() }

export function productMatchesRoom(product: Product, room: EstimateRoom) {
  const kind = room.kind
  if (!kind || kind === 'custom' || !(kind in roomCategories)) return true
  const category = normalize(`${product.category?.slug ?? ''} ${product.category?.name ?? ''}`)
  const normalizedCommon = commonCategories.map(normalize)
  if (normalizedCommon.some((term) => category.includes(term))) return true
  if (roomCategories[kind].some((term) => category.includes(normalize(term)))) return true
  const text = normalize(`${product.name} ${product.slug ?? ''}`)
  return roomTerms[kind].some((term) => text.includes(term))
}
