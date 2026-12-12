import { BathtubIcon, BedIcon, BuildingsIcon, CheckIcon, CookingPotIcon, DesktopIcon, HouseLineIcon, PlusIcon, PlantIcon, RulerIcon, CouchIcon, SquaresFourIcon, TrashIcon, ForkKnifeIcon } from '@phosphor-icons/react'
import { useLayoutEffect, useRef } from 'react'
import type { EstimateRoom } from '../../../models/planning/estimate-draft'
import { roomAreas } from '../../../models/planning/estimate-room'
import living from '../../../models/assets/images/projects/biet-thu-vuon-binh-chanh-living-room.webp'
import bedroom from '../../../models/assets/images/projects/nha-pho-san-trong-an-phu-primary-bedroom.webp'
import kitchen from '../../../models/assets/images/projects/can-ho-ven-song-thao-dien-kitchen.webp'
import bathroom from '../../../models/assets/images/projects/can-ho-ven-song-thao-dien-bathroom.webp'
import dining from '../../../models/assets/images/projects/biet-thu-vuon-binh-chanh-kitchen-dining.webp'
import office from '../../../models/assets/images/projects/van-phong-sang-tao-nam-sai-gon-open-workspace.webp'
import outdoor from '../../../models/assets/images/projects/nha-pho-san-trong-an-phu-courtyard-living.webp'

const roomKinds = [
  { id: 'living', name: 'Phòng khách', image: living, Icon: CouchIcon },
  { id: 'bedroom', name: 'Phòng ngủ', image: bedroom, Icon: BedIcon },
  { id: 'kitchen', name: 'Nhà bếp', image: kitchen, Icon: CookingPotIcon },
  { id: 'bathroom', name: 'Phòng tắm', image: bathroom, Icon: BathtubIcon },
  { id: 'dining', name: 'Phòng ăn', image: dining, Icon: ForkKnifeIcon },
  { id: 'office', name: 'Văn phòng', image: office, Icon: DesktopIcon },
  { id: 'outdoor', name: 'Ban công', image: outdoor, Icon: PlantIcon },
  { id: 'custom', name: 'Khu vực tùy chỉnh', image: '', Icon: PlusIcon },
] as const
const displayArea = (value: number | null) => value === null ? '—' : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value)} m²`

export function RoomTabs({ rooms, selected, label, onSelect, showAll = false }: { rooms: EstimateRoom[]; selected?: string; label: string; onSelect: (id: string) => void; showAll?: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, DOMRect>())
  useLayoutEffect(() => {
    const next = new Map<string, DOMRect>()
    container.current?.querySelectorAll<HTMLButtonElement>('[data-room-id]').forEach((element) => {
      const id = element.dataset.roomId!
      const rect = element.getBoundingClientRect()
      const previous = positions.current.get(id)
      next.set(id, rect)
      if (!previous || typeof element.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      const dx = previous.left - rect.left
      const dy = previous.top - rect.top
      if (dx || dy) element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
    })
    positions.current = next
  }, [rooms])
  return <div className="estimator-page__room-tabs" ref={container} aria-label={label}>{showAll ? <button type="button" className={selected === 'all' ? 'is-active' : ''} aria-pressed={selected === 'all'} onClick={() => onSelect('all')}>Tất cả</button> : null}{rooms.map((room) => <button key={room.id} data-room-id={room.id} type="button" className={selected === room.id ? 'is-active' : ''} aria-pressed={selected === room.id} onClick={() => onSelect(room.id)}>{room.name || 'Khu vực chưa đặt tên'}</button>)}</div>
}

export function RoomChoices({ selected, onChoose }: { selected?: string; onChoose: (id: string, name: string) => void }) {
  return <div className="estimator-page__room-grid">{roomKinds.map(({ id, name, image, Icon }) => <button type="button" key={id} className={`estimator-page__room-choice${selected === id ? ' is-selected' : ''}${!image ? ' is-custom' : ''}`} aria-pressed={selected === id} onClick={() => onChoose(id, name)}>
    {image ? <img src={image} alt="" loading="lazy" /> : null}<span className="estimator-page__room-choice-label"><Icon size={21} weight="light" />{name}</span>{selected === id ? <span className="estimator-page__room-check"><CheckIcon size={15} weight="bold" /></span> : null}
  </button>)}</div>
}

export function RoomEditor({ room, index, onChange, onDelete }: { room: EstimateRoom; index: number; onChange: (change: Partial<EstimateRoom>) => void; onDelete: () => void }) {
  const areas = roomAreas(room)
  const dimensions = [['length', 'Chiều dài (m)'], ['width', 'Chiều rộng (m)'], ['height', 'Chiều cao (m)']] as const
  const length = Number(room.length) || 0
  const width = Number(room.width) || 0
  const ratio = length > 0 && width > 0 ? Math.max(.65, Math.min(1.35, length / width)) : 1
  const heightRatio = Number(room.height) > 0 ? Math.max(.55, Math.min(1.3, Number(room.height) / 3)) : 1
  const topMiddle = 122 - 105 * heightRatio
  const topSide = 169 - 106 * heightRatio
  return <section className="estimator-page__room-editor" aria-label={`Thông số ${room.name}`}>
    <div className="estimator-page__room-editor-head"><span className="estimator-page__room-icon"><RulerIcon size={22} /></span><div><h3>Thiết lập thông số không gian</h3><p>Khu vực {String(index + 1).padStart(2, '0')}</p></div><button type="button" className="estimator-page__remove" onClick={onDelete} aria-label={`Xóa khu vực ${room.name}`}><TrashIcon size={18} /></button></div>
    <div className="estimator-page__room-layout"><div className="estimator-page__room-inputs">
      <label className="estimator-field"><span>Tên khu vực</span><input value={room.name} maxLength={100} onChange={(event) => onChange({ name: event.target.value })} /></label>
      <div className="estimator-page__dimension-grid">{dimensions.map(([key, label]) => <label className="estimator-field" key={key}><span>{label}</span><input type="number" min="0" max="1000" step="0.1" inputMode="decimal" value={room[key] ?? ''} onChange={(event) => onChange({ [key]: event.target.value })} /></label>)}</div>
      <label className="estimator-field"><span>Diện tích cửa cần loại trừ khỏi tường (m²)</span><input type="number" min="0" step="0.1" value={room.openings ?? '0'} onChange={(event) => onChange({ openings: event.target.value })} /></label>
      {areas.grossWall !== null && areas.wall === null ? <small className="estimator-page__validation">Diện tích cửa phải nhỏ hơn hoặc bằng diện tích tường.</small> : null}
      <details className="estimator-page__manual-area"><summary>Không biết kích thước? Nhập trực tiếp diện tích sàn</summary><label className="estimator-field"><span>Diện tích sàn trực tiếp (m²)</span><input type="number" min="0" step="0.1" value={room.floorOverride ?? ''} placeholder="Để trống để tính từ kích thước" onChange={(event) => onChange({ floorOverride: event.target.value })} /><small>Diện tích tường vẫn cần chiều dài, chiều rộng và chiều cao.</small></label></details>
    </div><div className="estimator-page__diagram" aria-label={`Sơ đồ phòng, diện tích sàn ${displayArea(areas.floor)}`}>
      <svg viewBox="0 0 300 210" role="img" aria-hidden="true"><g transform={`translate(150 97) scale(${ratio} 1) translate(-150 -97)`}><path className="estimator-page__wall-left" d={`M35 ${topSide} L150 ${topMiddle} L150 122 L35 169 Z`} /><path className="estimator-page__wall-right" d={`M150 ${topMiddle} L265 ${topSide} L265 169 L150 122 Z`} /><path className="estimator-page__floor" d="M35 169 L150 122 L265 169 L150 207 Z" /><path className="estimator-page__diagram-line" d={`M35 ${topSide} L150 ${topMiddle} L265 ${topSide} M35 ${topSide} V169 L150 207 L265 169 V${topSide} M150 ${topMiddle} V122 M35 169 L150 122 L265 169`} /></g><text x="150" y="176" textAnchor="middle">{displayArea(areas.floor)}</text></svg>
      <span className="estimator-page__diagram-dim">{room.length || '—'} × {room.width || '—'} × {room.height || '—'} m</span>
    </div></div>
    <div className="estimator-page__surfaces"><div><SquaresFourIcon size={22} /><span>Diện tích sàn<strong>{displayArea(areas.floor)}</strong></span></div><div><BuildingsIcon size={22} /><span>Diện tích tường thực<strong>{displayArea(areas.wall)}</strong></span></div><div><HouseLineIcon size={22} /><span>Diện tích trần<strong>{displayArea(areas.ceiling)}</strong></span></div></div>
  </section>
}
