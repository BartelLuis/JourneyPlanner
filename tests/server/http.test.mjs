/* Integriertes HTTP-Test des Produktionsservers:
 * Auth-Gate, Login, Sicherheits-Header, Rides-CRUD, Traversal-Schutz. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { createAppServer } from '../../server/index.mjs'
import { hashPassword } from '../../server/auth.mjs'
import { UserStore } from '../../server/store.mjs'

const PASSWORD = 'test-passwort-1'

let app
let base
let dataDir
let cookie = ''

const ride = (id) => ({
  id,
  savedAt: '2026-12-30T12:00:00Z',
  date: '2026-05-05T09:00:00Z',
  line: 'RE70',
  mode: 'REGIONAL_RAIL',
  from: { name: 'Hamburg Hbf' },
  to: { name: 'Kiel Hbf' },
  distanceKm: 100,
})

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'jp-server-test-'))
  new UserStore(dataDir).setPassword('tester', await hashPassword(PASSWORD))
  app = createAppServer({
    distDir: 'tests/fixtures/dist',
    dataDir,
    cookieSecure: false,
    trustProxy: false,
    sessionTtlMs: 60_000,
    log: { info() {}, warn() {}, error() {} },
  })
  await new Promise((resolveReady) => app.server.listen(0, '127.0.0.1', resolveReady))
  base = `http://127.0.0.1:${app.server.address().port}`
})

afterAll(() => {
  app.stop()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('Auth-Gate & Security-Header', () => {
  it('leitet Unauthentifizierte zu /login weiter', async () => {
    const res = await fetch(`${base}/`, { redirect: 'manual' })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('schützt Assets und API', async () => {
    const assetRes = await fetch(`${base}/assets/app.js`, { redirect: 'manual' })
    expect(assetRes.status).toBe(303)
    const apiRes = await fetch(`${base}/api/rides`)
    expect(apiRes.status).toBe(401)
  })

  it('setzt Security-Header auf jeder Antwort', async () => {
    const res = await fetch(`${base}/login`)
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  })

  it('_login-Site enthält kein Markup von Nutzereingaben', async () => {
    const res = await fetch(`${base}/login?e=<script>alert(1)</script>`)
    const text = await res.text()
    expect(text).not.toContain('<script>alert(1)')
  })
})

describe('Login', () => {
  it('weist falsche Daten ab (Formular & JSON)', async () => {
    const formRes = await fetch(`${base}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'username=tester&password=falsch',
    })
    expect(formRes.status).toBe(303)
    expect(formRes.headers.get('location')).toBe('/login?e=invalid')

    const jsonRes = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username: 'tester', password: 'auch-falsch' }),
    })
    expect(jsonRes.status).toBe(401)
  })

  it('akzeptiert korrekte Daten und setzt HttpOnly-Cookie', async () => {
    const res = await fetch(`${base}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `username=tester&password=${encodeURIComponent(PASSWORD)}`,
    })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/')
    const setCookie = res.headers.getSetCookie()
    const sessionCookieStr = setCookie.find((c) => c.startsWith('jp_session='))
    expect(sessionCookieStr).toBeDefined()
    expect(sessionCookieStr).toContain('HttpOnly')
    expect(sessionCookieStr).toContain('SameSite=Lax')
    cookie = sessionCookieStr.split(';')[0]
  })

  it('erkennt unbekannten Nutzer gleich abweisend', async () => {
    const res = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ username: 'niemand', password: 'was-auch-immer-9' }),
    })
    expect(res.status).toBe(401)
  })

  it('übernimmt neu angelegte Nutzer ohne Neustart (Hot-Reload)', async () => {
    // Zweite Store-Instanz schreibt users.json, während der Server läuft
    new UserStore(dataDir).setPassword('spatz', await hashPassword('spatz-passwort-9'))
    const res = await fetch(`${base}/login`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'username=spatz&password=spatz-passwort-9',
    })
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/')
  })
})

describe('Geschützte App & API (mit Session)', () => {
  it('serve App und Assets nur mit Cookie', async () => {
    const indexRes = await fetch(`${base}/`, { headers: { cookie } })
    expect(indexRes.status).toBe(200)
    expect(await indexRes.text()).toContain('fixture-app')
    const assetRes = await fetch(`${base}/assets/app.js`, { headers: { cookie } })
    expect(assetRes.status).toBe(200)
    const missing = await fetch(`${base}/assets/gibt-es-nicht.js`, { headers: { cookie } })
    expect(missing.status).toBe(404)
  })

  it('blocked Pfad-Traversal (encodiert)', async () => {
    const rawPath = '/assets/%2e%2e/server/index.mjs'
    const status = await new Promise((resolveStatus) => {
      const req = http.request(
        { host: '127.0.0.1', port: app.server.address().port, path: rawPath, headers: { cookie } },
        (res) => {
          resolveStatus(res.statusCode)
          res.resume()
        },
      )
      req.end()
    })
    expect(status).toBe(404)
  })

  it('/api/me meldet den Nutzer', async () => {
    const res = await fetch(`${base}/api/me`, { headers: { cookie } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ username: 'tester' })
  })
})

describe('Rides-API', () => {
  it('CRUD läuft validiert durch', async () => {
    let res = await fetch(`${base}/api/rides`, { headers: { cookie } })
    expect((await res.json()).rides).toEqual([])

    res = await fetch(`${base}/api/rides`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(ride('ride-1')),
    })
    expect(res.status).toBe(201)

    res = await fetch(`${base}/api/rides`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(ride('ride-1')),
    })
    expect(res.status).toBe(409)

    res = await fetch(`${base}/api/rides`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ ...ride('ride-2'), deletedFromClient: true }),
    })
    expect(res.status).toBe(400)

    // PUT (Liste)
    res = await fetch(`${base}/api/rides`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify([{ ...ride('ride-1'), note: 'Test' }, ride('ride-2')]),
    })
    expect(res.status).toBe(200)
    const { rides } = await res.json()
    expect(rides).toHaveLength(2)

    // PUT Einzel
    res = await fetch(`${base}/api/rides/ride-2`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ ...ride('ride-2'), distanceKm: 123.4 }),
    })
    expect(res.status).toBe(200)

    res = await fetch(`${base}/api/rides/ride-2`, {
      method: 'PUT',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ ...ride('ride-OTHER') }),
    })
    expect(res.status).toBe(400)

    // DELETE
    res = await fetch(`${base}/api/rides/ride-2`, { method: 'DELETE', headers: { cookie } })
    expect(res.status).toBe(200)
    res = await fetch(`${base}/api/rides/ride-2`, { method: 'DELETE', headers: { cookie } })
    expect(res.status).toBe(404)

    res = await fetch(`${base}/api/rides`, { headers: { cookie } })
    expect((await res.json()).rides).toHaveLength(1)
  })

  it('lehnt übergroße Bodies ab', async () => {
    const big = { ...ride('big-1'), note: 'x'.repeat(300 * 1024) }
    const res = await fetch(`${base}/api/rides`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(big),
    })
    expect([400, 413]).toContain(res.status)
  })

  it('blockiert Cross-Origin-POSTs (Origin-Check)', async () => {
    const res = await fetch(`${base}/api/rides`, {
      method: 'POST',
      headers: {
        cookie,
        'content-type': 'application/json',
        origin: 'https://boese.example',
      },
      body: JSON.stringify(ride('x-origin-1')),
    })
    expect(res.status).toBe(403)
  })
})
