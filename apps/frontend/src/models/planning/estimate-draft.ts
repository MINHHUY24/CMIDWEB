export type EstimateLine = { id: string; productId: number; area: string; exclusion: string; waste: string; coats: string; quantity: string; surface: 'floor' | 'wall' | 'ceiling'; areaMode?: 'room' | 'manual' }
export type EstimateRoom = { id: string; name: string; lines: EstimateLine[]; kind?: string; length?: string; width?: string; height?: string; openings?: string; floorOverride?: string }
export type EstimateDraft = { version: 1; name: string; rooms: EstimateRoom[] }
export const estimateStorageKey = 'cmid-estimator-v1'
export const emptyEstimate = (): EstimateDraft => ({ version: 1, name: '', rooms: [] })

export function readEstimate(): EstimateDraft {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(estimateStorageKey) || 'null')
    if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || !('name' in value) || typeof value.name !== 'string' || !('rooms' in value) || !Array.isArray(value.rooms)) return emptyEstimate()
    const rooms = value.rooms.filter((room): room is EstimateRoom => room && typeof room === 'object' && typeof room.id === 'string' && typeof room.name === 'string' && Array.isArray(room.lines) && room.lines.every((line: EstimateLine) => line && typeof line.id === 'string' && Number.isInteger(line.productId) && line.productId > 0 && typeof line.quantity === 'string' && typeof line.area === 'string' && typeof line.exclusion === 'string' && typeof line.waste === 'string' && typeof line.coats === 'string' && ['floor', 'wall', 'ceiling'].includes(line.surface)))
    return { version: 1, name: value.name, rooms }
  } catch { return emptyEstimate() }
}

export function appendEstimateLine(roomId: string, newRoomName: string, line: Omit<EstimateLine, 'id'>) {
  const draft = readEstimate()
  let room = draft.rooms.find((item) => item.id === roomId)
  if (!room) {
    const name = newRoomName.trim()
    if (!name) throw new Error('Vui lòng nhập tên khu vực.')
    room = { id: crypto.randomUUID(), name, lines: [] }
    draft.rooms.push(room)
  }
  room.lines.push({ ...line, id: crypto.randomUUID() })
  localStorage.setItem(estimateStorageKey, JSON.stringify(draft))
}

/** Stable key across retries and tabs for the same draft and customer. */
export async function estimateRequestKey(signature: string) {
  if (!crypto.subtle) throw new Error('Trình duyệt cần kết nối bảo mật để gửi dự toán.')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature)))
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = Array.from(hash.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
