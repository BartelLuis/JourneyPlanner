import { describe, expect, it } from 'vitest'
import { monthKey } from '../src/lib/format'
import {
  monthlySeries,
  productSplit,
  topLines,
  topStations,
  totals,
  yearlySeries,
} from '../src/lib/stats'
import type { Ride } from '../src/lib/storage'

const ride = (over: Partial<Ride>): Ride => ({
  id: over.id ?? crypto.randomUUID(),
  savedAt: '2026-12-30T12:00:00Z',
  date: '2026-06-15T10:00:00Z',
  line: 'RE70',
  mode: 'REGIONAL_RAIL',
  from: { name: 'Hamburg Hbf' },
  to: { name: 'Kiel Hbf' },
  plannedDep: '2026-06-15T10:00:00Z',
  actualDep: '2026-06-15T10:05:00Z',
  plannedArr: '2026-06-15T11:10:00Z',
  actualArr: '2026-06-15T11:15:00Z',
  distanceKm: 100,
  ...over,
})

describe('Statistiken', () => {
  const rides: Ride[] = [
    ride({ date: '2026-06-15T10:00:00Z', distanceKm: 100, actualDep: '2026-06-15T10:05:00Z' }),
    ride({
      id: 'b',
      date: '2026-07-02T08:00:00Z',
      distanceKm: 300.5,
      mode: 'HIGHSPEED_RAIL',
      line: 'ICE 588',
      plannedDep: '2026-07-02T08:00:00Z',
      actualDep: '2026-07-02T08:00:00Z',
      from: { name: 'Hamburg Hbf' },
      to: { name: 'Berlin Hbf' },
    }),
    ride({
      id: 'c',
      date: '2025-12-31T23:30:00Z',
      distanceKm: 42,
      plannedDep: '2025-12-31T23:30:00Z',
      actualDep: '2025-12-31T23:30:00Z',
    }),
    ride({
      id: 'd',
      date: '2027-03-05T12:00:00Z',
      distanceKm: 10,
      plannedDep: undefined,
      actualDep: undefined,
    }),
  ]

  it('monthKey bildet Zeitzone Europe/Berlin ab', () => {
    // 23:30 UTC am 31.12. ist in Berlin schon der 01.01. des Folgejahres
    expect(monthKey('2025-12-31T23:30:00Z')).toBe('2026-01')
    expect(monthKey('2026-06-15T10:00:00Z')).toBe('2026-06')
  })

  it('monthlySeries: km & Fahrten je Monat (2026)', () => {
    const m2026 = monthlySeries(rides, 2026)
    expect(m2026).toHaveLength(12)
    const july = m2026.find((m) => m.key === '2026-07')
    const june = m2026.find((m) => m.key === '2026-06')
    expect(june?.km).toBe(100)
    expect(june?.rides).toBe(1)
    expect(july?.km).toBeCloseTo(300.5)
    expect(july?.rides).toBe(1)
    // Dezember 2025-Ride (23:30Z) zählt nach Berlin-Zeit zu Jan 2026
    const jan = m2026.find((m) => m.key === '2026-01')
    expect(jan?.km).toBe(42)
    expect(jan?.rides).toBe(1)
  })

  it('yearlySeries gruppiert nach Jahr', () => {
    const y = yearlySeries(rides)
    expect(y.map((x) => x.year).join(',')).toBe('2026,2027')
    expect(y[0].km).toBeCloseTo(442.5)
    expect(y[1].km).toBe(10)
  })

  it('totals berechnet Pünktlichkeit und Verspätung', () => {
    const t = totals(rides)
    expect(t.rides).toBe(4)
    expect(t.km).toBeCloseTo(452.5)
    // Abfahrten: +5, +0/-0? (pünktlich), +0, eine ohne Echtzeit
    expect(t.avgDelay).toBe(2)
    expect(t.onTimeShare).toBeCloseTo(2 / 3)
  })

  it('topLines sortiert nach Häufigkeit', () => {
    const lines = topLines(rides)
    expect(lines[0].line).toBe('RE70')
    expect(lines[0].count).toBe(3)
  })

  it('topStations zählt Start und Ziel', () => {
    const stations = topStations(rides)
    expect(stations[0].name).toBe('Hamburg Hbf')
    expect(stations[0].count).toBe(4)
    expect(stations.find((s) => s.name === 'Kiel Hbf')?.count).toBe(3)
  })

  it('productSplit gruppiert nach Produkt', () => {
    const p = productSplit(rides)
    const regional = p.find((x) => x.mode === 'REGIONAL_RAIL')
    const ice = p.find((x) => x.mode === 'HIGHSPEED_RAIL')
    expect(regional?.km).toBeCloseTo(152)
    expect(ice?.km).toBeCloseTo(300.5)
  })
})
