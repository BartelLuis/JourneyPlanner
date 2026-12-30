/* Unit-Tests für die dateibasierten Stores (inkl. Hot-Reload der Nutzer). */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UserStore, RideStore, assertUsername } from '../../server/store.mjs'
import { hashPassword, verifyPassword } from '../../server/auth.mjs'

let dataDir

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'jp-store-test-'))
})

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

describe('UserStore', () => {
  it('legt Nutzer an und lädt sie wieder', async () => {
    const store = new UserStore(dataDir)
    store.setPassword('alfa', await hashPassword('alfa-passwort-9'))
    const reloaded = new UserStore(dataDir)
    expect(reloaded.usernames).toContain('alfa')
    expect(await verifyPassword('alfa-passwort-9', reloaded.get('alfa').hash)).toBe(true)
  })

  it('übernimmt externe Änderungen am users.json ohne Neustart (Hot-Reload)', async () => {
    const laufendeInstanz = new UserStore(dataDir) // simuliert den laufenden Server
    const cliInstanz = new UserStore(dataDir) // simuliert „npm run user -- add"
    cliInstanz.setPassword('bravo', await hashPassword('bravo-passwort-9'))
    expect(laufendeInstanz.usernames).toContain('bravo')
    expect(laufendeInstanz.get('bravo')).not.toBeNull()
  })

  it('remove entfernt Nutzer, Datei-Reload bleibt konsistent', async () => {
    const store = new UserStore(dataDir)
    store.setPassword('gamma', await hashPassword('gamma-passwort-9'))
    store.remove('gamma')
    expect(new UserStore(dataDir).get('gamma')).toBeNull()
    expect(() => store.remove('gamma')).toThrow(/existiert nicht/)
  })

  it('reject unzulässige Nutzernamen', () => {
    expect(() => assertUsername('hat/../pfad')).toThrow()
    expect(() => assertUsername('')).toThrow()
    expect(assertUsername('luis.m-2')).toBe('luis.m-2')
  })
})

describe('RideStore', () => {
  const ride = (id) => ({
    id,
    savedAt: '2026-12-30T12:00:00Z',
    date: '2026-06-15T10:00:00Z',
    line: 'RE70',
    mode: 'REGIONAL_RAIL',
    from: { name: 'A' },
    to: { name: 'B' },
    distanceKm: 10,
  })

  it('CRUD mit Sortierung und Fehlerfällen', () => {
    const store = new RideStore(dataDir)
    store.add('kunde-1', ride('r-1'))
    // Duplikat
    expect(() => store.add('kunde-1', ride('r-1'))).toThrow(/existiert bereits/)
    // Falscher Nutzername (Traversal-Schutz)
    expect(() => store.list('../batman')).toThrow(/Ungültiger Nutzername/)
    expect(() => store.add('nun%2Fso', ride('x'))).toThrow(/Ungültiger Nutzername/)

    store.add('kunde-1', { ...ride('r-0'), date: '2026-01-01T10:00:00Z' })
    let list = store.list('kunde-1')
    expect(list.map((r) => r.id)).toEqual(['r-1', 'r-0']) // absteigend nach date

    store.replace('kunde-1', 'r-0', { ...ride('r-0'), distanceKm: 55 })
    expect(store.list('kunde-1').find((r) => r.id === 'r-0').distanceKm).toBe(55)

    expect(() => store.replace('kunde-1', 'gibt-es-nicht', ride('gibt-es-nicht'))).toThrow(/nicht gefunden/)
    store.remove('kunde-1', 'r-1')
    expect(store.list('kunde-1').map((r) => r.id)).toEqual(['r-0'])
    expect(() => store.remove('kunde-1', 'r-1')).toThrow(/nicht gefunden/)
  })
})
