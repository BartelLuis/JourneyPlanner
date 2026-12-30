export interface RidePoint {
  id?: string
  name: string
  lat?: number
  lon?: number
}

/** Eine getrackte Zugfahrt. */
export interface Ride {
  id: string
  savedAt: string
  /** Zeitpunkt (geplant) des Starts – Basis für Statistiken */
  date: string
  tripId?: string
  /** Anzeigebezeichnung der Linie, z. B. "RE70" oder "ICE 588" */
  line: string
  /** MOTIS-Produkt/Mode, z. B. REGIONAL_RAIL, SUBURBAN … */
  mode: string
  operator?: string
  from: RidePoint
  to: RidePoint
  plannedDep?: string
  actualDep?: string
  plannedArr?: string
  actualArr?: string
  distanceKm?: number
  /** true, wenn Distanz nur Luftlinie (manuelle Fahrt o. ä.) */
  approximate?: boolean
  note?: string
}

export interface RecentStation {
  id: string
  name: string
  lat: number
  lon: number
  at: string
}

const RECENTS_KEY = 'jp.recents.v1'

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------- Zuletzt gesucht */

export function loadRecentStations(): RecentStation[] {
  const list = read<RecentStation[]>(RECENTS_KEY) ?? []
  return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string') : []
}

export function addRecentStation(station: {
  id?: string
  name: string
  lat?: number
  lon?: number
}): void {
  if (!station.id || station.lat === undefined || station.lon === undefined) return
  const list = loadRecentStations().filter((s) => s.id !== station.id)
  list.unshift({
    id: station.id,
    name: station.name,
    lat: station.lat,
    lon: station.lon,
    at: new Date().toISOString(),
  })
  write(RECENTS_KEY, list.slice(0, 12))
}

/* ------------------------------------------------- Katalog-Cache (Refresh) */

export interface CatalogCache {
  fetchedAt: string
  stations: unknown[]
}

export function loadCatalogCache(): CatalogCache | null {
  const cache = read<CatalogCache>('jp.catalog.v1')
  if (!cache || !Array.isArray(cache.stations) || cache.stations.length === 0) return null
  if (typeof cache.fetchedAt !== 'string') return null
  return cache
}

export function saveCatalogCache(stations: unknown[]): boolean {
  return write('jp.catalog.v1', { fetchedAt: new Date().toISOString(), stations })
}
