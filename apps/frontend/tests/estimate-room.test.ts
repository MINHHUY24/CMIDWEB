import { describe, expect, it } from 'vitest'
import { lineArea, roomAreas } from '../src/models/planning/estimate-room'
import type { EstimateLine, EstimateRoom } from '../src/models/planning/estimate-draft'

const room: EstimateRoom = { id: 'room', name: 'Phòng khách', length: '6', width: '5', height: '3', openings: '5', lines: [] }
const line: EstimateLine = { id: 'line', productId: 1, area: '12', exclusion: '2', waste: '10', coats: '1', quantity: '', surface: 'wall', areaMode: 'room' }
describe('estimator room surfaces', () => {
  it('calculates floor, ceiling and net walls using metres and excludes openings once', () => {
    expect(roomAreas(room)).toEqual({ floor: 30, ceiling: 30, grossWall: 66, openings: 5, wall: 61 })
    expect(lineArea(room, line)).toEqual({ area: '66', exclusion: '5' })
    expect(lineArea(room, { ...line, surface: 'ceiling' })).toEqual({ area: '30', exclusion: '0' })
  })
  it('keeps legacy manual areas and accepts a direct floor area without fabricating wall dimensions', () => {
    expect(lineArea(room, { ...line, areaMode: undefined })).toEqual({ area: '12', exclusion: '2' })
    expect(roomAreas({ id: 'x', name: 'x', lines: [], floorOverride: '25' })).toEqual({ floor: 25, ceiling: 25, grossWall: null, openings: 0, wall: null })
  })
  it('rejects invalid dimensions and openings larger than the wall', () => {
    expect(roomAreas({ ...room, width: '-1' }).floor).toBeNull()
    expect(roomAreas({ ...room, openings: '67' }).wall).toBeNull()
    expect(roomAreas({ ...room, floorOverride: '-2' }).floor).toBeNull()
  })
})
