import { describe, expect, it } from 'vitest'
import { rideIdFromPath, validateRide, validateRideList } from '../../server/validate.mjs'

const baseRide = () => ({
  id: 'test-id-1',
  savedAt: '2026-12-30T12:00:00Z',
  date: '2026-06-15T10:00:00Z',
  line: 'RE70',
  mode: 'REGIONAL_RAIL',
  from: { id: 'de-DELFI_x', name: 'Hamburg Hbf', lat: 53.55, lon: 10.0 },
  to: { id: 'de-DELFI_y', name: 'Kiel Hbf', lat: 54.32, lon: 10.13 },
  plannedDep: '2026-06-15T10:00:00Z',
  actualDep: '2026-06-15T10:05:00Z',
  plannedArr: '2026-06-15T11:10:00Z',
  actualArr: '2026-06-15T11:15:00Z',
  distanceKm: 100.25,
  operator: 'metronom',
  note: 'Alles sauber',
})

describe('validateRide', () => {
  it('akzeptiert eine vollständige Fahrt', () => {
    const result = validateRide(baseRide())
    expect(result.error).toBeUndefined()
    expect(result.value.distanceKm).toBe(100.3)
  })

  it('akzeptiert minimalen Ride ohne optional Felder', () => {
    const minimal = {
      id: 'abc',
      line: 'ICE 5',
      mode: 'HIGHSPEED_RAIL',
      date: '2026-12-24T18:00:00Z',
      from: { name: 'A' },
      to: { name: 'B' },
    }
    const result = validateRide(minimal)
    expect(result.error).toBeUndefined()
    expect(result.value.savedAt).toBeDefined()
  })

  it('lehnt unbekannte Felder ab', () => {
    const ride = { ...baseRide(), boese: '<script>' }
    expect(validateRide(ride).error).toContain('boese')
  })

  it('lehnt unbekannte Felder in from/to ab', () => {
    const ride = baseRide()
    ride.from.extra = 'x'
    expect(validateRide(ride).error).toContain('unbekannte Felder')
  })

  it('validiert Pflichtfelder', () => {
    expect(validateRide({ ...baseRide(), id: '' }).error).toBeDefined()
    expect(validateRide({ ...baseRide(), line: '' }).error).toContain('Linie')
    expect(validateRide({ ...baseRide(), mode: 'ROCKET' }).error).toContain('mode')
    expect(validateRide({ ...baseRide(), date: 'nicht-iso' }).error).toContain('date')
  })

  it('validiert Zahlen & Koordinaten', () => {
    expect(validateRide({ ...baseRide(), distanceKm: 999999 }).error).toContain('distanceKm')
    expect(validateRide({ ...baseRide(), distanceKm: 'NaN' }).error).toContain('distanceKm')
    const faulty = baseRide()
    faulty.from.lat = 91
    expect(validateRide(faulty).error).toContain('lat')
  })

  it('erkennt untergeschlüsselte ISO-Zeiten', () => {
    expect(validateRide({ ...baseRide(), plannedDep: '15:30' }).error).toContain('ISO')
  })

  it('lehnt Encoding-Müll (doppelt encodierte Umlaute) ab', () => {
    const result = validateRide({ ...baseRide(), note: 'Bahnhof MÃ¼nchen' })
    expect(result.error).toContain('Encoding')
  })

  it('reine Umlaute im UTF-8 sind erlaubt', () => {
    const result = validateRide({ ...baseRide(), note: 'Mühleisen in Öhringen' })
    expect(result.error).toBeUndefined()
    expect(result.value.note).toBe('Mühleisen in Öhringen')
  })

  it('begrenzt Längen', () => {
    expect(validateRide({ ...baseRide(), note: 'x'.repeat(600) }).error).toContain('zu lang')
    expect(validateRide({ ...baseRide(), id: 'x'.repeat(200) }).error).toBeDefined()
  })
})

describe('validateRideList', () => {
  it('erkennt doppelte IDs und Nicht-Listen', () => {
    expect(validateRideList({}).error).toContain('Liste')
    expect(
      validateRideList([baseRide(), { ...baseRide(), savedAt: '2026-12-30T12:00:01Z' }]).error,
    ).toContain('Doppelte')
  })

  it('kappt bei übermäßiger Länge', () => {
    const tooMany = Array.from({ length: 5001 }, (_, i) => ({
      id: `id-${i}`,
      line: 'RE',
      mode: 'REGIONAL_RAIL',
      date: '2026-01-01T10:00:00Z',
      from: { name: 'A' },
      to: { name: 'B' },
    }))
    expect(validateRideList(tooMany).error).toContain('Maximal')
  })
})

describe('rideIdFromPath', () => {
  it('extrahiert und validiert IDs', () => {
    expect(rideIdFromPath('/api/rides/abc-123')).toBe('abc-123')
    expect(rideIdFromPath('/api/rides/')).toBeNull()
    expect(rideIdFromPath('/api/rides/hack%20attempt')).toBeNull()
    expect(rideIdFromPath('/api/rides/' + 'x'.repeat(200))).toBeNull()
  })
})
