import { monthKey } from './format'
import type { Ride } from './storage'

export interface MonthBucket {
  label: string
  key: string
  km: number
  rides: number
}

export interface YearBucket {
  year: number
  km: number
  rides: number
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
]

/** km & Fahrten je Monat für ein Kalenderjahr (12 Buckets). */
export function monthlySeries(rides: Ride[], year: number): MonthBucket[] {
  const buckets: MonthBucket[] = MONTH_LABELS.map((label, i) => ({
    label,
    key: `${year}-${String(i + 1).padStart(2, '0')}`,
    km: 0,
    rides: 0,
  }))
  for (const ride of rides) {
    if (!ride.date) continue
    const key = monthKey(ride.date)
    const b = buckets.find((x) => x.key === key)
    if (b) {
      b.km += ride.distanceKm ?? 0
      b.rides += 1
    }
  }
  return buckets
}

/** km & Fahrten je Jahr (aufsteigend). */
export function yearlySeries(rides: Ride[]): YearBucket[] {
  const map = new Map<number, YearBucket>()
  for (const ride of rides) {
    if (!ride.date) continue
    const year = Number(monthKey(ride.date).slice(0, 4))
    let b = map.get(year)
    if (!b) {
      b = { year, km: 0, rides: 0 }
      map.set(year, b)
    }
    b.km += ride.distanceKm ?? 0
    b.rides += 1
  }
  return [...map.values()].sort((a, b) => a.year - b.year)
}

export function yearsOf(rides: Ride[]): number[] {
  return yearlySeries(rides).map((b) => b.year)
}

export interface Totals {
  rides: number
  km: number
  avgDelay: number | null
  onTimeShare: number | null
  firstDate: string | null
  lastDate: string | null
}

export function totals(rides: Ride[]): Totals {
  let km = 0
  let delaySum = 0
  let delayCount = 0
  let onTime = 0
  let onTimeCount = 0
  let first: string | null = null
  let last: string | null = null
  for (const ride of rides) {
    km += ride.distanceKm ?? 0
    if (ride.plannedDep && ride.actualDep) {
      const d = (new Date(ride.actualDep).getTime() - new Date(ride.plannedDep).getTime()) / 60000
      if (!Number.isNaN(d)) {
        delaySum += d
        delayCount++
        onTimeCount++
        if (d <= 2) onTime++
      }
    }
    if (!first || ride.date < first) first = ride.date
    if (!last || ride.date > last) last = ride.date
  }
  return {
    rides: rides.length,
    km,
    avgDelay: delayCount ? Math.round(delaySum / delayCount) : null,
    onTimeShare: onTimeCount ? onTime / onTimeCount : null,
    firstDate: first,
    lastDate: last,
  }
}

export interface LineCount {
  line: string
  mode: string
  km: number
  count: number
}

/** Häufigste / längste Linien. */
export function topLines(rides: Ride[], limit = 6): LineCount[] {
  const map = new Map<string, LineCount>()
  for (const ride of rides) {
    const key = `${ride.mode}|${ride.line}`
    let l = map.get(key)
    if (!l) {
      l = { line: ride.line, mode: ride.mode, km: 0, count: 0 }
      map.set(key, l)
    }
    l.count++
    l.km += ride.distanceKm ?? 0
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.km - a.km).slice(0, limit)
}

export interface StationCount {
  name: string
  count: number
}

/** Häufigste Start-/Zielbahnhöfe. */
export function topStations(rides: Ride[], limit = 6): StationCount[] {
  const map = new Map<string, number>()
  for (const ride of rides) {
    for (const p of [ride.from, ride.to]) {
      if (!p?.name) continue
      map.set(p.name, (map.get(p.name) ?? 0) + 1)
    }
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }))
}

/** km-Verteilung nach Produkt (ICE, RE, S-Bahn …). */
export function productSplit(rides: Ride[]): { mode: string; km: number; rides: number }[] {
  const map = new Map<string, { mode: string; km: number; rides: number }>()
  for (const ride of rides) {
    let e = map.get(ride.mode)
    if (!e) {
      e = { mode: ride.mode, km: 0, rides: 0 }
      map.set(ride.mode, e)
    }
    e.km += ride.distanceKm ?? 0
    e.rides++
  }
  return [...map.values()].sort((a, b) => b.km - a.km).filter((x) => x.km > 0 || x.rides > 0)
}
