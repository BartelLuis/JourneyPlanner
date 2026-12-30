import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scryptAsync = promisify(scrypt)

/* ------------------------------------------------------------------ */
/* Passwort-Hashing (scrypt, eingebaute Node-Kryptografie)              */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32, maxmem: 64 * 1024 * 1024 }

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
    throw new Error('Passwort muss zwischen 8 und 256 Zeichen lang sein.')
  }
  const salt = randomBytes(16)
  const hash = await scryptAsync(password.normalize('NFKC'), salt, SCRYPT.keylen, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const N = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (
    !Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) ||
    N < 16384 || N > 1 << 22 || r < 8 || r > 32 || p < 1 || p > 4
  ) {
    return false
  }
  let salt
  let expected
  try {
    salt = Buffer.from(parts[4], 'base64')
    expected = Buffer.from(parts[5], 'base64')
  } catch {
    return false
  }
  if (salt.length < 8 || salt.length > 128 || expected.length < 16 || expected.length > 128) {
    return false
  }
  try {
    const hash = await scryptAsync(password.normalize('NFKC'), salt, expected.length, { N, r, p, maxmem: SCRYPT.maxmem })
    return hash.length === expected.length && timingSafeEqual(hash, expected)
  } catch {
    return false
  }
}

/**
 * Pseudoverify gegen einen festen Dummy-Hash, damit die Antwortzeit
 * nicht verrät, ob ein Nutzername existiert.
 */
let dummyPromise = null
export function verifyDummyPassword() {
  dummyPromise ??= hashPassword(randomBytes(24).toString('hex'))
  return dummyPromise
    .then((hash) => verifyPassword('falsches-passwort', hash))
    .catch(() => false)
}

/* ------------------------------------------------------------------ */
/* Sessions (opake Zufalls-Tokens, serverseitig gespeichert)             */

/* Hex-String als Schlüssel: Buffer-Objekte wären in Maps per Referenz
 * verglichen würden und niemals gefunden. */
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

export class Sessions {
  #map = new Map() // sha256(token) -> { username, expiresAt }
  #sweeper = null

  constructor(ttlMs = 7 * 24 * 60 * 60 * 1000) {
    this.ttlMs = ttlMs
  }

  create(username) {
    const token = randomBytes(32).toString('base64url')
    this.#map.set(sha256(token), { username, expiresAt: Date.now() + this.ttlMs })
    return token
  }

  get(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 128) return null
    const session = this.#map.get(sha256(token))
    if (!session) return null
    if (Date.now() > session.expiresAt) {
      this.#map.delete(sha256(token))
      return null
    }
    session.expiresAt = Date.now() + this.ttlMs // gleitende Verlängerung
    return { username: session.username }
  }

  destroy(token) {
    if (typeof token !== 'string') return
    this.#map.delete(sha256(token))
  }

  get size() {
    return this.#map.size
  }

  startSweeper(intervalMs = 15 * 60 * 1000) {
    this.#sweeper = setInterval(() => this.sweep(), intervalMs)
    this.#sweeper.unref?.()
    return () => {
      if (this.#sweeper) clearInterval(this.#sweeper)
      this.#sweeper = null
    }
  }

  sweep() {
    const now = Date.now()
    for (const [key, session] of this.#map) {
      if (now > session.expiresAt) this.#map.delete(key)
    }
  }
}

/* ------------------------------------------------------------------ */
/* Rate-Limiting (Sliding Window, pro Schlüssel)                        */

export class RateLimiter {
  #hits = new Map() // key -> Array<Zeitstempel>

  constructor({ windowMs, max }) {
    this.windowMs = windowMs
    this.max = max
  }

  /** true = erlaubt; false = Limit erreicht (kein Timestamp verbraucht) */
  check(key) {
    const now = Date.now()
    const list = (this.#hits.get(key) ?? []).filter((t) => now - t < this.windowMs)
    if (this.#hits.size > 5000) this.sweep(now)
    if (list.length >= this.max) {
      this.#hits.set(key, list)
      return false
    }
    list.push(now)
    this.#hits.set(key, list)
    return true
  }

  /** Sekunden, bis der älteste Eintrag aus dem Fenster rutscht (max. 1h). */
  retryAfterSec(key, capSec = 3600) {
    const list = this.#hits.get(key) ?? []
    if (!list.length) return capSec
    const remaining = Math.ceil((this.windowMs - (Date.now() - list[0])) / 1000)
    return Math.max(1, Math.min(capSec, remaining))
  }

  sweep(now = Date.now()) {
    for (const [key, list] of this.#hits) {
      const alive = list.filter((t) => now - t < this.windowMs)
      if (alive.length) this.#hits.set(key, alive)
      else this.#hits.delete(key)
    }
  }
}

/* ------------------------------------------------------------------ */
/* Cookies                                                              */

export function parseCookies(header) {
  const out = {}
  if (typeof header !== 'string') return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const name = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (name) out[name] = decodeURIComponent(value)
  }
  return out
}

export function sessionCookie(name, token, { maxAgeSec, secure }) {
  const flags = ['HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`, 'Path=/']
  if (secure) flags.push('Secure')
  return `${name}=${encodeURIComponent(token)}; ${flags.join('; ')}`
}

export function clearSessionCookie(name) {
  return `${name}=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/`
}
