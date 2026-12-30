import boundary from '../data/north-boundary.json'

export type StateCode = 'SH' | 'HH' | 'HB' | 'NI' | 'MV'

export const STATE_NAMES: Record<StateCode, string> = {
  SH: 'Schleswig-Holstein',
  HH: 'Hamburg',
  HB: 'Bremen',
  NI: 'Niedersachsen',
  MV: 'Mecklenburg-Vorpommern',
}

export const STATE_ORDER: StateCode[] = ['SH', 'HH', 'HB', 'NI', 'MV']

type Ring = number[][] // [lat, lon][]
interface StateBoundary {
  name: string
  rings: Ring[]
}

const stateRings: { code: StateCode; rings: Ring[] }[] = STATE_ORDER.map((code) => {
  const s = (boundary.states as Record<string, StateBoundary>)[code]
  return { code, rings: s ? s.rings : [] }
})

/* ------------------------------------------------------------------ */
/* Geometrie-Helfer                                                    */

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  return 2 * R * Math.asin(Math.sqrt(a))
}

export function pathKm(points: [number, number][]): number {
  let sum = 0
  for (let i = 1; i < points.length; i++) {
    sum += haversineKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])
  }
  return sum
}

/** Decodiert eine Google-Encoded-Polyline zu [lat, lon]-Paaren. */
export function decodePolyline(encoded: string, precision = 5): [number, number][] {
  const factor = Math.pow(10, precision)
  const out: [number, number][] = []
  let index = 0
  let lat = 0
  let lon = 0
  while (index < encoded.length) {
    let result = 0
    let shift = 0
    let b: number
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1
    result = 0
    shift = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lon += result & 1 ? ~(result >> 1) : result >> 1
    out.push([lat / factor, lon / factor])
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Punkt-in-Polygon & Bundesland-Zuordnung                            */

export function pointInRing(lat: number, lon: number, ring: Ring): boolean {
  let inside = false
  const n = ring.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = ring[i][0]
    const xi = ring[i][1]
    const yj = ring[j][0]
    const xj = ring[j][1]
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/** Ordnet eine Koordinate einem der 5 norddeutschen Bundesländer zu (oder null). */
export function stateOf(lat: number, lon: number): StateCode | null {
  for (const state of stateRings) {
    for (const ring of state.rings) {
      if (ring.length >= 4 && pointInRing(lat, lon, ring)) return state.code
    }
  }
  return null
}

export const isNorthGermany = (lat: number, lon: number): boolean => stateOf(lat, lon) !== null
