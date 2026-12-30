import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/* Datei-basierte Stores mit atomaren Schreibvorgängen
 * (write-to-tmp + rename). Einprozess-Betrieb, kein Locking nötig. */

const USERNAME_RE = /^[a-zA-Z0-9_.-]{1,32}$/

export function assertUsername(username) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    throw new Error('Ungültiger Nutzername (erlaubt: a-z, 0-9, _ . -; max. 32 Zeichen)')
  }
  return username
}

function atomicWrite(filePath, data) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, data, 'utf8')
  renameSync(tmp, filePath)
}

function readJsonSafe(filePath, log = console) {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch (err) {
    const backup = `${filePath}.korrupt-${Date.now()}`
    try {
      renameSync(filePath, backup)
      log.error(`[store] ${filePath} unlesbar – gesichert als ${backup}: ${err.message}`)
    } catch {
      /* ignore */
    }
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Nutzer                                                               */

export class UserStore {
  #file
  #log
  #users = null // Map<username, {username, hash, createdAt, updatedAt}>
  #loadedMtime = 0

  constructor(dataDir, log = console) {
    mkdirSync(dataDir, { recursive: true })
    this.#file = join(dataDir, 'users.json')
    this.#log = log
    this.#load()
  }

  #mtimeSafe() {
    try {
      return statSync(this.#file).mtimeMs
    } catch {
      return 0
    }
  }

  /** Lädt users.json neu, wenn sich die Datei geändert hat –
   *  erlaubt Nutzer-Verwaltung per CLI ohne Server-Neustart
   *  (z. B. „docker exec … npm run user -- add …"). */
  #maybeReload() {
    if (this.#mtimeSafe() !== this.#loadedMtime) this.#load()
  }

  #load() {
    const data = readJsonSafe(this.#file, this.#log)
    const list = Array.isArray(data?.users) ? data.users : []
    this.#users = new Map()
    for (const user of list) {
      if (
        user &&
        typeof user.username === 'string' &&
        USERNAME_RE.test(user.username) &&
        typeof user.hash === 'string'
      ) {
        this.#users.set(user.username, user)
      }
    }
    this.#loadedMtime = this.#mtimeSafe()
  }

  #save() {
    const users = [...this.#users.values()].sort((a, b) =>
      a.username.localeCompare(b.username),
    )
    atomicWrite(this.#file, `${JSON.stringify({ users }, null, 2)}\n`)
    this.#loadedMtime = this.#mtimeSafe()
  }

  get usernames() {
    this.#maybeReload()
    return [...this.#users.keys()].sort()
  }

  get(username) {
    this.#maybeReload()
    return this.#users.get(username) ?? null
  }

  /** Nutzer anlegen (setzt Passwort) oder Passwort ersetzen. */
  setPassword(username, hash, { create = true } = {}) {
    assertUsername(username)
    this.#maybeReload()
    const existing = this.#users.get(username)
    const now = new Date().toISOString()
    if (existing) {
      existing.hash = hash
      existing.updatedAt = now
    } else {
      if (!create) throw new Error('Nutzer existiert nicht')
      this.#users.set(username, {
        username,
        hash,
        createdAt: now,
        updatedAt: now,
      })
    }
    this.#save()
  }

  remove(username) {
    assertUsername(username)
    if (!this.#users.delete(username)) throw new Error('Nutzer existiert nicht')
    this.#save()
  }
}

/* ------------------------------------------------------------------ */
/* Fahrten (pro Nutzer eine JSON-Datei)                                 */

export class RideStore {
  #dir
  #log
  #cache = new Map() // username -> Ride[]

  constructor(dataDir, log = console) {
    this.#dir = resolve(dataDir, 'rides')
    mkdirSync(this.#dir, { recursive: true })
    this.#log = log
  }

  #file(username) {
    assertUsername(username)
    return join(this.#dir, `${username}.json`)
  }

  list(username) {
    assertUsername(username)
    const cached = this.#cache.get(username)
    if (cached) return cached
    const data = readJsonSafe(this.#file(username), this.#log)
    const rides = Array.isArray(data?.rides) ? data.rides : []
    const sorted = [...rides].sort((a, b) =>
      String(b.date ?? '').localeCompare(String(a.date ?? '')),
    )
    this.#cache.set(username, sorted)
    return sorted
  }

  #write(username, rides) {
    atomicWrite(this.#file(username), `${JSON.stringify({ rides }, null, 1)}\n`)
    this.#cache.set(username, rides)
  }

  setAll(username, rides) {
    assertUsername(username)
    this.#write(username, rides)
  }

  add(username, ride, { max = 5000 } = {}) {
    const rides = this.list(username)
    if (rides.some((r) => r.id === ride.id)) {
      const err = new Error('Fahrt mit dieser id existiert bereits')
      err.statusCode = 409
      throw err
    }
    if (rides.length >= max) {
      const err = new Error(`Maximal ${max} Fahrten erlaubt`)
      err.statusCode = 413
      throw err
    }
    const next = [ride, ...rides].sort((a, b) =>
      String(b.date ?? '').localeCompare(String(a.date ?? '')),
    )
    this.#write(username, next)
    return next
  }

  replace(username, id, ride) {
    const rides = this.list(username)
    const idx = rides.findIndex((r) => r.id === id)
    if (idx === -1) {
      const err = new Error('Fahrt nicht gefunden')
      err.statusCode = 404
      throw err
    }
    const next = [...rides.slice(0, idx), ride, ...rides.slice(idx + 1)]
    this.#write(username, next)
    return next
  }

  remove(username, id) {
    const rides = this.list(username)
    if (!rides.some((r) => r.id === id)) {
      const err = new Error('Fahrt nicht gefunden')
      err.statusCode = 404
      throw err
    }
    this.#write(
      username,
      rides.filter((r) => r.id !== id),
    )
  }
}
