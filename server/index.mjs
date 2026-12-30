#!/usr/bin/env node
/* JourneyPlanner Production-Server (keine externen Abhängigkeiten)
 *
 * - Statisches Bundle aus dist/ (nur mit gültiger Sitzung)
 * - Session-Authentifizierung (scrypt-Hashes, HttpOnly-Cookie, Rate-Limiting)
 * - JSON-API für Fahrten, pro Nutzer in data/rides/<name>.json (atomar geschrieben)
 * - Härtung: CSP & Security-Header, Origin-Check, Body-Limits, Whitelist-Validierung
 */
import { createServer as httpCreateServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

import {
  RateLimiter,
  Sessions,
  clearSessionCookie,
  parseCookies,
  sessionCookie,
  verifyDummyPassword,
  verifyPassword,
} from './auth.mjs'
import { RideStore, UserStore } from './store.mjs'
import { rideIdFromPath, validateRide, validateRideList } from './validate.mjs'

const COOKIE_NAME = 'jp_session'
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.map'])

/* ------------------------------------------------------------------ */
/* Helfer                                                               */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendText(res, status, text, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(text)
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(html)
}

function redirect(res, location, status = 303, extraHeaders = {}) {
  res.writeHead(status, {
    Location: location,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end()
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
}

/* ------------------------------------------------------------------ */
/* Login-Seite (ohne externe Assets, CSP-kompatibel)                    */

const LOGIN_ERRORS = {
  invalid: 'Nutzername oder Passwort ist falsch.',
  rate: 'Zu viele Anmeldeversuche. Bitte in ein paar Minuten erneut versuchen.',
  bye: 'Du wurdest abgemeldet.',
}

function loginPage(errorCode) {
  const errorBox = errorCode
    ? `<div class="error">${escapeHtml(LOGIN_ERRORS[errorCode] ?? 'Fehler.')}</div>`
    : ''
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Anmelden · JourneyPlanner</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { min-height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(1000px 500px at 80% -10%, rgba(236,0,22,.1), transparent 60%), #0b0f1a;
    color: #e6ebf5; padding: 16px; }
  .card { width: 100%; max-width: 380px; background: #141a2a; border: 1px solid #273350; border-radius: 22px; padding: 34px 30px; }
  .logo { width: 44px; height: 44px; border-radius: 12px; background: #ec0016; display: flex; align-items: center; justify-content: center; margin-bottom: 18px; }
  .logo svg { width: 26px; height: 26px; fill: #fff; display: block; }
  h1 { font-size: 22px; letter-spacing: -.02em; }
  .sub { color: #93a0bd; font-size: 14px; margin: 6px 0 20px; }
  label { display: block; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #93a0bd; margin: 14px 0 6px; }
  input { width: 100%; padding: 12px 14px; border-radius: 13px; border: 1px solid #273350; background: #0b0f1a; color: #e6ebf5; font-size: 15px; outline: none; }
  input:focus { border-color: rgba(236,0,22,.65); }
  button { margin-top: 22px; width: 100%; padding: 12px; border: 0; border-radius: 13px; background: #ec0016; color: #fff; font-size: 15px; font-weight: 800; cursor: pointer; }
  button:hover { filter: brightness(1.12); }
  .error { margin-top: 14px; background: rgba(239,68,68,.12); border: 1px solid rgba(239,68,68,.4); color: #fca5a5; border-radius: 12px; padding: 10px 14px; font-size: 13px; }
  .error.ok { background: rgba(34,197,94,.1); border-color: rgba(34,197,94,.4); color: #86efac; }
  .hint { margin-top: 18px; color: #5f6a85; font-size: 11px; line-height: 1.5; }
</style>
</head>
<body>
  <main class="card">
    <div class="logo" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 3h8a3 3 0 0 1 3 3v8l3 4v2h-2l-2-3H6l-2 3H2v-2l3-4V6a3 3 0 0 1 3-3Zm0 3v4h8V6H8Zm-1 9a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Zm10 0a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z"/></svg></div>
    <h1>JourneyPlanner</h1>
    <p class="sub">Zugfahrten-Tracker · Anmeldung erforderlich</p>
    ${errorBox}
    <form method="post" action="/login">
      <label for="username">Nutzername</label>
      <input id="username" name="username" required autocomplete="username" maxlength="40" autofocus>
      <label for="password">Passwort</label>
      <input id="password" name="password" type="password" required autocomplete="current-password" maxlength="256">
      <button type="submit">Anmelden</button>
    </form>
    <p class="hint">Zugangsdaten werden von der Server-Verwaltung eingerichtet
    („npm run user – add &lt;name&gt;“).</p>
  </main>
</body>
</html>`
}

/* ------------------------------------------------------------------ */
/* Request-Utilities                                                    */

class ReadError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readJsonBody(req, limit = 256 * 1024) {
  return new Promise((resolveBody, reject) => {
    const contentType = String(req.headers['content-type'] ?? '')
    if (!contentType.toLowerCase().startsWith('application/json')) {
      reject(new ReadError(415, 'Content-Type muss application/json sein'))
      req.resume()
      return
    }
    const chunks = []
    let size = 0
    let overLimit = false
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        if (!overLimit) {
          overLimit = true
          reject(new ReadError(413, 'Anfragekörper zu groß'))
        }
        return // weiter konsumieren, damit die Antwort sauber rausgeht
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (overLimit) return
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new ReadError(400, 'Ungültiges JSON'))
      }
    })
    req.on('error', () => reject(new ReadError(400, 'Übertragungsfehler')))
  })
}

function readFormBody(req, limit = 8 * 1024) {
  return new Promise((resolveBody, reject) => {
    const contentType = String(req.headers['content-type'] ?? '')
    if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
      reject(new ReadError(415, 'Ungültiger Content-Type'))
      req.resume()
      return
    }
    const chunks = []
    let size = 0
    let overLimit = false
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        if (!overLimit) {
          overLimit = true
          reject(new ReadError(413, 'Anfragekörper zu groß'))
        }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (overLimit) return
      resolveBody(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', () => reject(new ReadError(400, 'Übertragungsfehler')))
  })
}

function isHttps(req, trustProxy) {
  if (req.socket?.encrypted) return true
  if (trustProxy) {
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim()
    return proto === 'https'
  }
  return false
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xff = String(req.headers['x-forwarded-for'] ?? '')
    const first = xff.split(',')[0].trim()
    if (first) return first
  }
  return req.socket?.remoteAddress ?? 'unbekannt'
}

function sameOriginOk(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function wantsJson(req, contentType) {
  return (
    contentType.toLowerCase().startsWith('application/json') ||
    String(req.headers.accept ?? '').includes('application/json')
  )
}

function secureHeaders(res, { hsts }) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://tileserver.memomaps.de https://tile.openstreetmap.org",
      "connect-src 'self' https:",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      'upgrade-insecure-requests',
    ].join('; '),
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)')
  if (hsts) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
}

/* ------------------------------------------------------------------ */
/* Statische Dateien (dist/)                                            */

const gzipCache = new Map() // fsPath -> { etag, body }

function resolveStatic(root, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  if (decoded.split('/').includes('..')) return null
  const rootResolved = resolve(root)
  const fsPath = resolve(rootResolved, '.' + decoded)
  const rel = relative(rootResolved, fsPath)
  if (rel.startsWith('..') || rel === '') return decoded === '/' ? join(rootResolved, 'index.html') : null
  return fsPath
}

function serveStaticFile(req, res, fsPath, { immutable = true } = {}) {
  let stats
  try {
    stats = statSync(fsPath)
  } catch {
    sendText(res, 404, 'Nicht gefunden')
    return
  }
  if (!stats.isFile()) {
    sendText(res, 404, 'Nicht gefunden')
    return
  }
  const etag = `"${stats.size.toString(16)}-${stats.mtimeMs.toString(16)}"`
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag })
    res.end()
    return
  }

  const ext = extname(fsPath).toLowerCase()
  const type = MIME[ext] ?? 'application/octet-stream'
  let body = readFileSync(fsPath)
  let headers = {
    'Content-Type': type,
    ETag: etag,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-store',
  }

  const acceptEncoding = String(req.headers['accept-encoding'] ?? '')
  if (COMPRESSIBLE.has(ext) && acceptEncoding.includes('gzip')) {
    let cached = gzipCache.get(fsPath)
    if (!cached || cached.etag !== etag) {
      if (gzipCache.size > 64) gzipCache.clear()
      cached = { etag, body: gzipSync(body, { level: 6 }) }
      gzipCache.set(fsPath, cached)
    }
    body = cached.body
    headers = {
      ...headers,
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
    }
  }
  headers['Content-Length'] = body.length
  res.writeHead(200, headers)
  res.end(req.method === 'HEAD' ? undefined : body)
}

/* ------------------------------------------------------------------ */
/* Server-Fabrik                                                         */

export function createAppServer(options = {}) {
  const {
    distDir = 'dist',
    dataDir = 'data',
    sessionTtlMs = 7 * 24 * 60 * 60 * 1000,
    trustProxy = false,
    cookieSecure = 'auto',
    log = console,
  } = options

  const sessions = new Sessions(sessionTtlMs)
  const users = new UserStore(dataDir, log)
  const rides = new RideStore(dataDir, log)
  const loginLimit = new RateLimiter({ windowMs: 15 * 60 * 1000, max: 10 })
  const generalLimit = new RateLimiter({ windowMs: 10 * 1000, max: 300 })
  const stopSweeper = sessions.startSweeper()

  const rootDir = resolve(distDir)
  if (!existsSync(rootDir)) {
    log.warn(`[server] dist-Verzeichnis nicht gefunden: ${rootDir} – zuerst „npm run build" ausführen.`)
  }

  function requireSession(req, res, cookies, pathname) {
    const session = sessions.get(cookies[COOKIE_NAME])
    if (session) return session
    if (pathname.startsWith('/api/')) {
      sendJson(res, 401, { error: 'Nicht angemeldet' })
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      redirect(res, '/login')
    } else {
      sendJson(res, 401, { error: 'Nicht angemeldet' })
    }
    return null
  }

  async function handleLogin(req, res, url, ip) {
    const cookies = parseCookies(req.headers.cookie)
    if (sessions.get(cookies[COOKIE_NAME])) {
      redirect(res, '/')
      return
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const errorCode = ['invalid', 'rate', 'bye'].includes(url.searchParams.get('e') ?? '')
        ? url.searchParams.get('e')
        : null
      sendHtml(res, 200, loginPage(errorCode))
      return
    }
    if (req.method !== 'POST') {
      sendText(res, 405, 'Methode nicht erlaubt', { Allow: 'GET, POST' })
      return
    }
    if (!sameOriginOk(req)) {
      sendText(res, 403, 'Ursprung nicht erlaubt')
      return
    }

    let username = ''
    let password = ''
    const contentType = String(req.headers['content-type'] ?? '')
    let viaJson = false
    try {
      if (contentType.toLowerCase().startsWith('application/json')) {
        viaJson = true
        const body = await readJsonBody(req, 4 * 1024)
        if (
          body === null ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          typeof body.username !== 'string' ||
          typeof body.password !== 'string'
        ) {
          sendJson(res, 400, { error: 'Ungültige Anmeldedaten' })
          return
        }
        username = body.username
        password = body.password
      } else {
        const body = await readFormBody(req)
        const params = new URLSearchParams(body)
        username = params.get('username') ?? ''
        password = params.get('password') ?? ''
      }
    } catch (err) {
      sendText(res, err instanceof ReadError ? err.status : 400, err.message)
      return
    }

    username = username.trim().slice(0, 40)
    const userKey = `login-user:${username.toLowerCase().replace(/[^a-z0-9]/g, '_')}`
    const ipKey = `login-ip:${ip}`
    for (const key of [ipKey, userKey]) {
      if (!loginLimit.check(key)) {
        res.setHeader('Retry-After', String(loginLimit.retryAfterSec(key)))
        if (viaJson || wantsJson(req, contentType)) {
          sendJson(res, 429, { error: 'Zu viele Anmeldeversuche. Bitte später erneut versuchen.' })
        } else {
          redirect(res, '/login?e=rate')
        }
        return
      }
    }

    const user = username ? users.get(username) : null
    const ok = user
      ? await verifyPassword(password, user.hash)
      : await verifyDummyPassword()

    if (!user || !ok) {
      log.warn(`[auth] fehlgeschlagen: ip=${ip} user=${username || '<leer>'}`)
      if (viaJson || wantsJson(req, contentType)) {
        sendJson(res, 401, { error: 'Nutzername oder Passwort ist falsch.' })
      } else {
        redirect(res, '/login?e=invalid')
      }
      return
    }

    const token = sessions.create(user.username)
    const secure = cookieSecure === true || (cookieSecure === 'auto' && isHttps(req, trustProxy))
    res.setHeader(
      'Set-Cookie',
      sessionCookie(COOKIE_NAME, token, { maxAgeSec: Math.round(sessionTtlMs / 1000), secure }),
    )
    if (viaJson || wantsJson(req, contentType)) {
      sendJson(res, 200, { ok: true, username: user.username })
    } else {
      redirect(res, '/')
    }
  }

  async function handleRides(req, res, url, session) {
    const username = session.username
    const id = rideIdFromPath(url.pathname)

    try {
      if (req.method === 'GET' && url.pathname === '/api/rides') {
        sendJson(res, 200, { rides: rides.list(username) })
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/rides') {
        if (!sameOriginOk(req)) {
          sendText(res, 403, 'Ursprung nicht erlaubt')
          return
        }
        const body = await readJsonBody(req)
        const result = validateRide(body)
        if (result.error) {
          sendJson(res, 400, { error: result.error })
          return
        }
        const all = rides.add(username, result.value)
        sendJson(res, 201, { ride: result.value, rides: all })
        return
      }
      if (req.method === 'PUT' && url.pathname === '/api/rides') {
        if (!sameOriginOk(req)) {
          sendText(res, 403, 'Ursprung nicht erlaubt')
          return
        }
        const body = await readJsonBody(req, 1024 * 1024)
        const result = validateRideList(body)
        if (result.error) {
          sendJson(res, 400, { error: result.error })
          return
        }
        rides.setAll(username, result.value)
        sendJson(res, 200, { rides: result.value })
        return
      }
      if (req.method === 'PUT' && id) {
        if (!sameOriginOk(req)) {
          sendText(res, 403, 'Ursprung nicht erlaubt')
          return
        }
        const body = await readJsonBody(req)
        const result = validateRide(body)
        if (result.error) {
          sendJson(res, 400, { error: result.error })
          return
        }
        if (result.value.id !== id) {
          sendJson(res, 400, { error: 'id im Body passt nicht zur URL' })
          return
        }
        rides.replace(username, id, result.value)
        sendJson(res, 200, { ride: result.value })
        return
      }
      if (req.method === 'DELETE' && id) {
        if (!sameOriginOk(req)) {
          sendText(res, 403, 'Ursprung nicht erlaubt')
          return
        }
        rides.remove(username, id)
        sendJson(res, 200, { ok: true })
        return
      }
      sendText(res, 405, 'Methode nicht erlaubt', { Allow: 'GET, POST, PUT, DELETE' })
    } catch (err) {
      const status = err instanceof ReadError ? err.status : (err.statusCode ?? 500)
      if (status >= 500) {
        log.error(`[api] Fahrten-Fehler (${username}):`, err)
        sendJson(res, 500, { error: 'Serverfehler' })
      } else {
        sendJson(res, status, { error: err.message })
      }
    }
  }

  const server = httpCreateServer((req, res) => {
    const started = Date.now()
    try {
      secureHeaders(res, { hsts: isHttps(req, trustProxy) })
      const url = new URL(req.url ?? '/', 'http://journeyplanner.local')
      const ip = clientIp(req, trustProxy)
      const cookies = parseCookies(req.headers.cookie)

      if (url.pathname === '/healthz') {
        sendJson(res, 200, { ok: true })
        log.info(`[http] ${req.method} ${url.pathname} 200 ${Date.now() - started}ms`)
        return
      }

      if (!generalLimit.check(`ip:${ip}`)) {
        sendText(res, 429, 'Zu viele Anfragen', {
          'Retry-After': String(generalLimit.retryAfterSec(`ip:${ip}`)),
        })
        return
      }

      if (url.pathname === '/login') {
        void handleLogin(req, res, url, ip).finally(() => {
          log.info(`[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`)
        })
        return
      }

      const session = requireSession(req, res, cookies, url.pathname)
      if (!session) {
        log.info(`[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`)
        return
      }

      if (req.method === 'POST' && (url.pathname === '/api/logout' || url.pathname === '/logout')) {
        if (!sameOriginOk(req)) {
          sendText(res, 403, 'Ursprung nicht erlaubt')
          return
        }
        sessions.destroy(cookies[COOKIE_NAME])
        res.setHeader('Set-Cookie', clearSessionCookie(COOKIE_NAME))
        if (String(req.headers.accept ?? '').includes('application/json')) {
          sendJson(res, 200, { ok: true })
        } else {
          redirect(res, '/login?e=bye')
        }
        log.info(`[http] POST ${url.pathname} 200 ${Date.now() - started}ms`)
        return
      }

      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/me') {
          sendJson(res, 200, { username: session.username })
        } else if (url.pathname === '/api/rides' || url.pathname.startsWith('/api/rides/')) {
          void handleRides(req, res, url, session).finally(() => {
            log.info(
              `[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms (${session.username})`,
            )
          })
        } else {
          sendJson(res, 404, { error: 'Unbekannter API-Endpunkt' })
        }
        return
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendText(res, 405, 'Methode nicht erlaubt', { Allow: 'GET, HEAD' })
        return
      }

      if (url.pathname === '/' || url.pathname === '/index.html') {
        serveStaticFile(req, res, join(rootDir, 'index.html'), { immutable: false })
        return
      }
      if (url.pathname === '/favicon.ico') {
        const fav = join(rootDir, 'favicon.ico')
        if (existsSync(fav)) {
          serveStaticFile(req, res, fav)
        } else {
          sendText(res, 404, 'Nicht gefunden')
        }
        return
      }

      const fsPath = resolveStatic(rootDir, url.pathname)
      if (fsPath && existsSync(fsPath)) {
        serveStaticFile(req, res, fsPath, {
          immutable: url.pathname.startsWith('/assets/'),
        })
      } else {
        sendText(res, 404, 'Nicht gefunden')
      }
      log.info(`[http] ${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms (${session.username})`)
    } catch (err) {
      log.error('[http] Unerwarteter Fehler:', err)
      if (!res.headersSent) {
        sendText(res, 500, 'Serverfehler')
      } else {
        res.end()
      }
    }
  })

  server.on('clientError', (err, socket) => {
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
    } catch {
      /* ignore */
    }
    void err
  })

  return {
    server,
    sessions,
    stores: { users, rides },
    stop() {
      stopSweeper()
      server.close()
    },
  }
}

/* ------------------------------------------------------------------ */
/* CLI-Einstieg                                                          */

function env(name, fallback) {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

function envBool(name, fallback = false) {
  const raw = env(name, String(fallback)).toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes'
}

async function main() {
  const port = Number(env('PORT', '8787'))
  const host = env('HOST', '127.0.0.1')
  const dataDir = resolve(env('DATA_DIR', 'data'))
  const distDir = resolve(env('DIST_DIR', 'dist'))
  const ttlHours = Number(env('SESSION_TTL_HOURS', '168'))
  const trustProxy = envBool('TRUST_PROXY', false)
  const cookieSecureRaw = env('COOKIE_SECURE', 'auto').toLowerCase()
  const cookieSecure = ['true', 'false', 'auto'].includes(cookieSecureRaw)
    ? cookieSecureRaw === 'true'
      ? true
      : cookieSecureRaw === 'false'
        ? false
        : 'auto'
    : 'auto'

  const app = createAppServer({
    distDir,
    dataDir,
    sessionTtlMs: (Number.isFinite(ttlHours) && ttlHours > 0 ? ttlHours : 168) * 60 * 60 * 1000,
    trustProxy,
    cookieSecure,
  })

  if (app.stores.users.usernames.length === 0) {
    console.warn('')
    console.warn('  ⚠ Es sind noch keine Nutzer eingerichtet.')
    console.warn('    Ersten Nutzer anlegen:  npm run user -- add <name>')
    console.warn('    (danach starten und anmelden)')
    console.warn('')
  }

  if (!existsSync(distDir)) {
    console.warn(`  ⚠ Kein Build gefunden (${distDir}) – zuerst „npm run build" ausführen.`)
  }

  app.server.listen(port, host, () => {
    console.log(`\n  JourneyPlanner-Server`)
    console.log(`  →  http://${host}:${port}`)
    console.log(`  ·  dist: ${distDir}`)
    console.log(`  ·  data: ${dataDir}`)
    console.log(`  ·  Nutzer: ${app.stores.users.usernames.join(', ') || '(keine)'}`)
    console.log(`  ·  HTTPS/härtungsrelevante env-Optionen: siehe README\n`)
  })

  const shutdown = (signal) => {
    console.log(`\n  Beende Server (${signal}) …`)
    app.stop()
    setTimeout(() => process.exit(0), 250).unref()
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isMain) {
  main().catch((err) => {
    console.error('Server konnte nicht gestartet werden:', err)
    process.exit(1)
  })
}

export { loginPage, escapeHtml }
export const __internal = { resolveStatic, secureHeaders, sendJson }
