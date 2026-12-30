import { mapStops } from '../api/motis'
import type { Place } from '../api/types'
import { stateOf, type StateCode } from './geo'
import { loadCatalogCache, saveCatalogCache } from './storage'

export const MODE_BITS: Record<string, number> = {
  HIGHSPEED_RAIL: 1,
  LONG_DISTANCE: 2,
  NIGHT_RAIL: 4,
  REGIONAL_RAIL: 8,
  SUBURBAN: 16,
  SUBWAY: 32,
  TRAM: 64,
  BUS: 128,
  FERRY: 256,
  COACH: 512,
  OTHER: 1024,
}

export function modesToMask(modes: string[] | undefined): number {
  let m = 0
  for (const mode of modes ?? []) {
    // Pseudo-Modes wie TRANSIT/RAIL überspringen
    if (!(mode in MODE_BITS)) continue
    m |= MODE_BITS[mode]
  }
  return m
}

export function maskToModes(mask: number): string[] {
  const out: string[] = []
  for (const [mode, bit] of Object.entries(MODE_BITS)) {
    if (mask & bit) out.push(mode)
  }
  return out
}

export interface CatalogStation {
  id: string
  /** alternative Haltestellen-IDs (andere Datenquellen) */
  alts?: string[]
  name: string
  lat: number
  lon: number
  /** Bundesland (SH, HH, HB, NI, MV) */
  st: StateCode
  /** Produkt-Bitmaske */
  m: number
}

let bundledPromise: Promise<CatalogStation[]> | null = null

/** Gebündelter Katalog (src/data/north-stations.json) – lazy geladen. */
export function bundledStations(): Promise<CatalogStation[]> {
  bundledPromise ??= import('../data/north-stations.json').then(
    (m) => (m.default as unknown as CatalogStation[]) ?? [],
  )
  return bundledPromise
}

/** Aktueller Katalog: Cache (API-Refresh) vor Bündel-Daten bevorzugt. */
export async function getStations(): Promise<{ stations: CatalogStation[]; source: 'cache' | 'bundled'; fetchedAt: string | null }> {
  const cached = loadCatalogCache()
  if (cached && Array.isArray(cached.stations) && cached.stations.length > 0) {
    return {
      stations: cached.stations as CatalogStation[],
      source: 'cache',
      fetchedAt: cached.fetchedAt,
    }
  }
  return { stations: await bundledStations(), source: 'bundled', fetchedAt: null }
}

function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function score(query: string, name: string): number {
  const q = fold(query)
  const n = fold(name)
  if (n === q) return 3
  if (n.startsWith(q)) return 2
  if (n.includes(q)) return 1
  return 0
}

/** Einfache Ranking-Suche im Katalog. */
export function searchStations(stations: CatalogStation[], query: string, limit = 12): CatalogStation[] {
  const q = query.trim()
  if (!q) return []
  const out: { s: CatalogStation; v: number }[] = []
  for (const s of stations) {
    const v = score(q, s.name)
    if (v > 0) out.push({ s, v })
  }
  out.sort((a, b) => b.v - a.v || a.s.name.localeCompare(b.s.name))
  return out.slice(0, limit).map((x) => x.s)
}

function dedupe(stops: Place[]): CatalogStation[] {
  const out: CatalogStation[] = []
  const used = new Set<string>()
  const clusters: { lat: number; lon: number; entry: CatalogStation }[] = []
  for (const p of stops) {
    if (used.has(p.stopId ?? '')) continue
    const state = stateOf(p.lat, p.lon)
    if (!state) continue
    // bereits vorhandener Eintrag in ~180 m Nähe?
    const near = clusters.find(
      (c) =>
        Math.abs(c.lat - p.lat) < 0.0016 &&
        Math.abs(c.lon - p.lon) < 0.0026 &&
        fold(c.entry.name).slice(0, 12) === fold(p.name).slice(0, 12),
    )
    if (near) {
      // bevorzugt DELFI-IDs (kanonisch für Deutschland)
      const isDelfi = (p.stopId ?? '').startsWith('de-DELFI')
      if (isDelfi && !near.entry.id.startsWith('de-DELFI')) {
        const alts = near.entry.alts ?? []
        near.entry.alts = [near.entry.id, ...alts].slice(0, 4)
        near.entry.id = p.stopId ?? near.entry.id
      } else if (p.stopId) {
        near.entry.alts = [...(near.entry.alts ?? []), p.stopId].slice(0, 4)
      }
      near.entry.m |= modesToMask(p.modes)
      near.entry.lat = (near.entry.lat + p.lat) / 2
      near.entry.lon = (near.entry.lon + p.lon) / 2
      if (isDelfi) near.entry.name = p.name
      used.add(p.stopId ?? '')
      continue
    }
    if (!p.stopId) continue
    used.add(p.stopId)
    clusters.push({
      lat: p.lat,
      lon: p.lon,
      entry: {
        id: p.stopId,
        name: p.name,
        lat: p.lat,
        lon: p.lon,
        st: state,
        m: modesToMask(p.modes),
      },
    })
  }
  for (const c of clusters) out.push(c.entry)
  out.sort((a, b) => a.name.localeCompare(b.name))
  return out
}

export const NORTH_BBOX = { minLat: 51.2, minLon: 6.4, maxLat: 55.2, maxLon: 14.6 }

/** Lädt den Bahnhofs-Katalog für Norddeutschland live von der API und cached ihn. */
export async function refreshStations(): Promise<CatalogStation[]> {
  // 2 Kacheln, damit die Einzelanfragen klein bleiben
  const b = NORTH_BBOX
  const midLat = (b.minLat + b.maxLat) / 2
  const [west, east] = await Promise.all([
    mapStops({ ...b, maxLat: midLat + 0.05 }),
    mapStops({ ...b, minLat: midLat - 0.05 }),
  ])
  const merged = dedupe([...west, ...east])
  saveCatalogCache(merged)
  return merged
}
