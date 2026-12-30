import { describe, expect, it } from 'vitest'
import {
  RateLimiter,
  Sessions,
  clearSessionCookie,
  hashPassword,
  parseCookies,
  sessionCookie,
  verifyDummyPassword,
  verifyPassword,
} from '../../server/auth.mjs'

describe('Passwort-Hashing (scrypt)', () => {
  it('erzeugt verifizierbaren Hash und lehnt falsche Passwörter ab', async () => {
    const hash = await hashPassword('super-geheim-1')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(await verifyPassword('super-geheim-1', hash)).toBe(true)
    expect(await verifyPassword('falsch', hash)).toBe(false)
    expect(await verifyPassword('', hash)).toBe(false)
  })

  it('normalisiert Unicode (NFKC) vor dem Hashen', async () => {
    const hash = await hashPassword('pässwörd-123')
    expect(await verifyPassword('pässwörd-123', hash)).toBe(true)
  })

  it('lehnt zu kurze Passwörter ab', async () => {
    await expect(hashPassword('kurz')).rejects.toThrow(/8/)
    await expect(hashPassword('')).rejects.toThrow()
  })

  it('verweigert defekte/falsch formatierte Hashes', async () => {
    expect(await verifyPassword('x', 'kein-hash')).toBe(false)
    expect(await verifyPassword('x', 'scrypt$1$1$1$AAAA$BBBB')).toBe(false)
    expect(await verifyPassword('x', '')).toBe(false)
    expect(await verifyPassword('', 'scrypt$16384$8$1$c2FsdA$aGFzaA')).toBe(false)
  })

  it('Dummy-Verify läuft ohne Fehler durch (Timing-Schutz)', async () => {
    await expect(verifyDummyPassword()).resolves.toBeDefined()
  })
})

describe('Sessions', () => {
  it('create/get/destroy', () => {
    const sessions = new Sessions(60_000)
    const token = sessions.create('anna')
    expect(token.length).toBeGreaterThanOrEqual(32)
    expect(sessions.get(token)).toEqual({ username: 'anna' })
    sessions.destroy(token)
    expect(sessions.get(token)).toBeNull()
  })

  it('läuft nach TTL ab', async () => {
    const sessions = new Sessions(5)
    const token = sessions.create('berta')
    expect(sessions.get(token)).not.toBeNull()
    await new Promise((r) => setTimeout(r, 25))
    expect(sessions.get(token)).toBeNull()
  })

  it('verwirft unplausible Tokens', () => {
    const sessions = new Sessions(60_000)
    expect(sessions.get('')).toBeNull()
    expect(sessions.get('zu-kurz')).toBeNull()
    expect(sessions.get('x'.repeat(500))).toBeNull()
  })
})

describe('RateLimiter', () => {
  it('blockt nach Erreichen des Limits', () => {
    const limiter = new RateLimiter({ windowMs: 1000, max: 3 })
    expect(limiter.check('ip')).toBe(true)
    expect(limiter.check('ip')).toBe(true)
    expect(limiter.check('ip')).toBe(true)
    expect(limiter.check('ip')).toBe(false)
    expect(limiter.retryAfterSec('ip')).toBeGreaterThan(0)
    // andere Schlüssel sind unabhängig
    expect(limiter.check('ip2')).toBe(true)
  })

  it('Fenster läuft ab', async () => {
    const limiter = new RateLimiter({ windowMs: 30, max: 1 })
    expect(limiter.check('k')).toBe(true)
    expect(limiter.check('k')).toBe(false)
    await new Promise((r) => setTimeout(r, 60))
    expect(limiter.check('k')).toBe(true)
  })
})

describe('Cookies', () => {
  it('parseCookies zerlegt Header', () => {
    const cookies = parseCookies('a=1; jp_session=abc%2Fdef; x=; broken')
    expect(cookies).toEqual({ a: '1', jp_session: 'abc/def', x: '' })
    expect(parseCookies(undefined)).toEqual({})
  })

  it('Session-Cookie enthält Härtungs-Flags', () => {
    expect(sessionCookie('jp_session', 'tok', { maxAgeSec: 60, secure: true })).toBe(
      'jp_session=tok; HttpOnly; SameSite=Lax; Max-Age=60; Path=/; Secure',
    )
    expect(sessionCookie('jp_session', 'tok', { maxAgeSec: 60, secure: false })).not.toContain('Secure')
    expect(clearSessionCookie('jp_session')).toContain('Max-Age=0')
  })
})
