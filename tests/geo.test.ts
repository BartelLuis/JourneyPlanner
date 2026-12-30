import { describe, expect, it } from 'vitest'
import {
  decodePolyline,
  haversineKm,
  isNorthGermany,
  pathKm,
  pointInRing,
  stateOf,
} from '../src/lib/geo'

describe('decodePolyline', () => {
  it('dekodiert das kanonische Google-Beispiel (Präzision 5)', () => {
    const out = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)
    expect(out).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ])
  })

  it('achtet auf die Präzision (Faktor 10^precision)', () => {
    // gleiche enkodierte Ganzzahl, andere Skala -> andere Koordinate
    const p5 = decodePolyline('_p~iF~ps|U', 5)
    const p6 = decodePolyline('_p~iF~ps|U', 6)
    expect(p5[0][0]).toBeCloseTo(38.5, 3)
    expect(p6[0][0]).toBeCloseTo(3.85, 3)
  })

  it('round-trip mit eigener Enkodierung (Präzision 6)', () => {
    const pts: [number, number][] = [
      [53.551085, 9.993682],
      [53.651976, 10.101923],
    ]
    let lat = 0
    let lon = 0
    let encoded = ''
    const enc = (value: number): string => {
      let v = value < 0 ? ~(value << 1) : value << 1
      let out = ''
      while (v >= 0x20) {
        out += String.fromCharCode((0x20 | (v & 0x1f)) + 63)
        v >>= 5
      }
      return out + String.fromCharCode(v + 63)
    }
    for (const [la, lo] of pts) {
      const dla = Math.round(la * 1e6) - lat
      const dlo = Math.round(lo * 1e6) - lon
      lat = Math.round(la * 1e6)
      lon = Math.round(lo * 1e6)
      encoded += enc(dla) + enc(dlo)
    }
    const decoded = decodePolyline(encoded, 6)
    expect(decoded[0][0]).toBeCloseTo(pts[0][0], 5)
    expect(decoded[1][0]).toBeCloseTo(pts[1][0], 5)
    expect(decoded[1][1]).toBeCloseTo(pts[1][1], 5)
  })
})

describe('haversineKm / pathKm', () => {
  it('Hamburg–Berlin ≈ 256 km', () => {
    const d = haversineKm(53.5511, 9.9937, 52.52, 13.405)
    expect(d).toBeGreaterThan(240)
    expect(d).toBeLessThan(270)
  })

  it('pathKm summiert Streckenabschnitte', () => {
    const km = pathKm([
      [53.55, 10.0],
      [54.09, 10.4],
      [54.32, 10.12],
    ])
    const direct = haversineKm(53.55, 10.0, 54.32, 10.12)
    expect(km).toBeGreaterThan(direct)
    expect(km).toBeLessThan(direct * 1.6)
  })
})

describe('Bundesland-Zuordnung (echte Grenzdaten)', () => {
  it('Großstädte landen im richtigen Bundesland', () => {
    expect(stateOf(53.5511, 9.9937)).toBe('HH') // Hamburg
    expect(stateOf(53.8655, 10.6866)).toBe('SH') // Lübeck
    expect(stateOf(52.3759, 9.7326)).toBe('NI') // Hannover
    expect(stateOf(54.0833, 12.1333)).toBe('MV') // Rostock
    expect(stateOf(53.5537, 8.5877)).toBe('HB') // Bremerhaven
    expect(stateOf(53.0761, 8.8077)).toBe('HB') // Bremen
  })

  it('Inselbahnhöfe gehören dazu (Sylt, Borkum)', () => {
    expect(stateOf(54.9082, 8.3111)).toBe('SH') // Westerland/Sylt
    expect(stateOf(53.5622, 6.647)).toBe('NI') // Borkum
  })

  it('norddeutsche Stationen werden erkannt, südliche nicht', () => {
    expect(isNorthGermany(53.55, 10.0)).toBe(true)
    expect(isNorthGermany(51.4556, 7.0116)).toBe(false) // Essen (NRW)
    expect(isNorthGermany(52.52, 13.405)).toBe(false) // Berlin
    expect(isNorthGermany(51.0504, 13.7373)).toBe(false) // Dresden
  })
})

describe('pointInRing', () => {
  const square = [
    [0, 0],
    [0, 10],
    [10, 10],
    [10, 0],
    [0, 0],
  ]
  it('innerhalb / außerhalb', () => {
    expect(pointInRing(5, 5, square)).toBe(true)
    expect(pointInRing(15, 5, square)).toBe(false)
    expect(pointInRing(-1, -1, square)).toBe(false)
  })
})
