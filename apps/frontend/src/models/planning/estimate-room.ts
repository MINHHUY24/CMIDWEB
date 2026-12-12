import type { EstimateLine, EstimateRoom } from './estimate-draft'

function positive(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const number = Number(value)
  return Number.isFinite(number) && number > 0 && number <= 1000 ? number : null
}
function nonnegative(value: unknown): number | null {
  if (value === undefined || value === '') return 0
  if (typeof value !== 'string') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 1000000 ? number : null
}

/** Rectangular room in metres; openings apply only to walls. */
export function roomAreas(room: EstimateRoom) {
  const length = positive(room.length)
  const width = positive(room.width)
  const height = positive(room.height)
  const override = room.floorOverride ? positive(room.floorOverride) : null
  const floor = room.floorOverride ? override : length && width ? length * width : null
  const grossWall = length && width && height ? 2 * (length + width) * height : null
  const openings = nonnegative(room.openings)
  const wall = grossWall !== null && openings !== null && openings <= grossWall ? grossWall - openings : null
  return { floor, ceiling: floor, grossWall, openings, wall }
}

/** Existing lines without areaMode remain manual, preserving saved estimates. */
export function lineArea(room: EstimateRoom, line: EstimateLine) {
  if (line.areaMode !== 'room') return { area: line.area, exclusion: line.exclusion }
  const areas = roomAreas(room)
  const area = line.surface === 'wall' ? areas.grossWall : areas[line.surface]
  const exclusion = line.surface === 'wall' ? areas.openings : 0
  return { area: area === null ? '' : String(area), exclusion: exclusion === null ? '' : String(exclusion) }
}
