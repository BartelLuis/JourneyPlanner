/*
 * Erzeugt:
 *  1. src/data/north-boundary.json  – vereinfachte Bundesland-Außengrenzen
 *     der 5 norddeutschen Länder (via Overpass/OSM, admin_level=4)
 *  2. src/data/north-stations.json  – alle Bahnstationen (SCHIENEN-Verkehr)
 *     in Norddeutschland (via Transitous/MOTIS map/stops)
 *
 * Nur für die Entwicklung/aktualisieren des gebündelten Katalogs nötig.
 * Läuft mit reinem Node (>=18), keine npm-Abhängigkeiten.
 */
import { writeFileSync } from 'node:fs'

const STATES = [
  ['SH', 'Schleswig-Holstein'],
  ['HH', 'Hamburg'],
  ['HB', 'Bremen'],
  ['NI', 'Niedersachsen'],
  ['MV', 'Mecklenburg-Vorpommern'],
]

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const MOTIS_BASE = 'https://api.transitous.org/api'
const UA =
  'JourneyPlanner-DataGen/1.0 (open-source Zugfahrten-Tracker; Kontakt siehe Repositorium)'

const delay = (ms) => new Promise((r) => setTimeout(r, ms))

/* ------------------------------------------------------------------ */
/* Overpass: Bundesland-Grenzen                                       */

async function fetchOverpass(query) {
  let lastErr = null
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': UA,
          },
          body: 'data=' + encodeURIComponent(query),
        })
        if (res.status === 429) {
          console.warn(`Overpass ${endpoint} 429 – warte 15s (Versuch ${attempt + 1})`)
          await delay(15000)
          continue
        }
        if (res.ok) {
          console.log(`Overpass: ${endpoint} ok`)
          return await res.json()
        }
        lastErr = new Error(`HTTP ${res.status} von ${endpoint}`)
      } catch (e) {
        lastErr = e
      }
      await delay(3000)
    }
  }
  throw lastErr ?? new Error('Overpass nicht erreichbar')
}

const samePoint = (a, b) =>
  Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9

/** Ways zu geschlossenen Ringen verketten (role=outer). */
function assembleRings(members) {
  const ways = members
    .filter(
      (m) => m.type === 'way' && m.role === 'outer' && Array.isArray(m.geometry) && m.geometry.length > 1,
    )
    .map((m) => m.geometry.map((g) => [g.lat, g.lon]))
  const rings = []
  while (ways.length) {
    ways.sort((a, b) => b.length - a.length)
    const ring = ways.shift()
    let extended = true
    while (extended) {
      extended = false
      const head = ring[0]
      const tail = ring[ring.length - 1]
      for (let i = 0; i < ways.length; i++) {
        const w = ways[i]
        const wHead = w[0]
        const wTail = w[w.length - 1]
        if (samePoint(tail, wHead)) {
          for (let k = 1; k < w.length; k++) ring.push(w[k])
        } else if (samePoint(tail, wTail)) {
          for (let k = w.length - 2; k >= 0; k--) ring.push(w[k])
        } else if (samePoint(head, wTail)) {
          for (let k = w.length - 2; k >= 0; k--) ring.unshift(w[k])
        } else if (samePoint(head, wHead)) {
          for (let k = w.length - 2; k >= 0; k--) ring.unshift(w[k])
        } else {
          continue
        }
        ways.splice(i, 1)
        extended = true
        break
      }
    }
    if (!samePoint(ring[0], ring[ring.length - 1])) ring.push([...ring[0]])
    rings.push(ring)
  }
  return rings
}

function segDist(p, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const x = a[0] + t * dx
  const y = a[1] + t * dy
  return Math.hypot(p[0] - x, p[1] - y)
}

/** Douglas-Peucker in Grad. */
function rdp(points, eps) {
  if (points.length < 3) return points
  let maxDist = -1
  let idx = 0
  for (let i = 1; i < points.length - 1; i++) {
    const d = segDist(points[i], points[0], points[points.length - 1])
    if (d > maxDist) {
      maxDist = d
      idx = i
    }
  }
  if (maxDist <= eps) return [points[0], points[points.length - 1]]
  const left = rdp(points.slice(0, idx + 1), eps)
  const right = rdp(points.slice(idx), eps)
  return [...left.slice(0, -1), ...right]
}

async function buildBoundaries() {
  const query =
    '[out:json][timeout:120];(' +
    STATES.map(
      ([, name]) =>
        `relation["boundary"="administrative"]["admin_level"="4"]["name"="${name}"];`,
    ).join('') +
    ');out geom;'
  const data = await fetchOverpass(query)
  const out = { generatedAt: new Date().toISOString(), states: {} }
  for (const [code, name] of STATES) {
    const isMatch = (e) =>
      e.type === 'relation' && e.tags?.admin_level === '4' && e.tags?.name === name
    if (!data.elements.some(isMatch)) {
      throw new Error(`Relation für ${name} nicht gefunden`)
    }
    const candidates = data.elements.filter(isMatch)
    const chosen =
      candidates.find((e) => e.tags?.boundary === 'administrative') ?? candidates[0]
    const ringsRaw = assembleRings(chosen.members)
    const rings = ringsRaw
      .map((r) => rdp(r, 0.003).map(([lat, lon]) => [round(lat, 4), round(lon, 4)]))
      .filter((r) => r.length >= 8)
    out.states[code] = { name, rings }
    const pts = rings.reduce((s, r) => s + r.length, 0)
    console.log(
      `${code} (${name}): ${rings.length} Ringe, ${pts} Punkte (roh: ${ringsRaw.reduce((s, r) => s + r.length, 0)})`,
    )
  }
  return out
}

const round = (v, d) => {
  const f = Math.pow(10, d)
  return Math.round(v * f) / f
}

/* ------------------------------------------------------------------ */
/* Punkt-in-Ring                                                       */

function pointInRing(lat, lon, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0]
    const xi = ring[i][1]
    const yj = ring[j][0]
    const xj = ring[j][1]
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

const STATE_ORDER = ['HH', 'HB', 'SH', 'NI', 'MV']

function stateOf(boundary, lat, lon) {
  for (const code of STATE_ORDER) {
    for (const ring of boundary.states[code].rings) {
      if (pointInRing(lat, lon, ring)) return code
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* MOTIS: Bahnstationen                                                */

const MODE_BITS = {
  HIGHSPEED_RAIL: 1,
  LONG_DISTANCE: 2,
  NIGHT_RAIL: 4,
  REGIONAL_RAIL: 8,
  SUBURBAN: 16,
  SUBWAY: 32,
  TRAM: 64,
  BUS: 128,
  FERRY: 256,
  COACH: 512,
  OTHER: 1024,
}

const modesToMask = (modes) =>
  (modes ?? []).reduce((m, mode) => m | (MODE_BITS[mode] ?? 0), 0)

async function fetchStops(bbox, tag) {
  const qs = new URLSearchParams({
    min: `${bbox.minLat},${bbox.minLon}`,
    max: `${bbox.maxLat},${bbox.maxLon}`,
    modes: 'RAIL',
    grouped: 'true',
  })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${MOTIS_BASE}/v6/map/stops?${qs}`, {
        headers: { 'User-Agent': UA },
      })
      if (res.status === 429) {
        console.warn(`MOTIS 429 (${tag}) – warte 10s`)
        await delay(10000)
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      console.log(`MOTIS map/stops ${tag}: ${json.length} Haltestellen`)
      return json
    } catch (e) {
      console.warn(`MOTIS ${tag} Versuch ${attempt + 1} fehlgeschlagen: ${e.message}`)
      await delay(5000)
    }
  }
  throw new Error(`MOTIS-Abfrage (${tag}) endgültig fehlgeschlagen`)
}

function fold(s) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function dedupeStops(allStops, boundary) {
  const used = new Set()
  const out = []
  const clusters = []
  for (const p of allStops) {
    const id = p.stopId
    if (!id || used.has(id)) continue
    const state = stateOf(boundary, p.lat, p.lon)
    if (!state) continue
    used.add(id)
    const near = clusters.find(
      (c) =>
        Math.abs(c.lat - p.lat) < 0.0016 &&
        Math.abs(c.lon - p.lon) < 0.0026 &&
        fold(c.entry.name).slice(0, 12) === fold(p.name).slice(0, 12),
    )
    if (near) {
      const isDelfi = id.startsWith('de-DELFI')
      if (isDelfi && !near.entry.id.startsWith('de-DELFI')) {
        near.entry.alts = [near.entry.id, ...(near.entry.alts ?? [])].slice(0, 4)
        near.entry.id = id
        near.entry.name = p.name
      } else if (!isDelfi) {
        near.entry.alts = [...(near.entry.alts ?? []), id].slice(0, 4)
      }
      near.entry.m |= modesToMask(p.modes)
      continue
    }
    clusters.push({ lat: p.lat, lon: p.lon, name: p.name, entry: { id, name: p.name, lat: p.lat, lon: p.lon, st: state, m: modesToMask(p.modes) } })
  }
  for (const c of clusters) {
    out.push({
      id: c.entry.id,
      name: c.entry.name,
      lat: round(c.entry.lat, 6),
      lon: round(c.entry.lon, 6),
      st: c.entry.st,
      m: c.entry.m,
      ...(c.entry.alts?.length ? { alts: c.entry.alts } : {}),
    })
  }
  const collator = new Intl.Collator('de')
  out.sort((a, b) => collator.compare(a.name, b.name))
  return out
}

/* ------------------------------------------------------------------ */

async function main() {
  console.log('== Bundesland-Grenzen (Overpass) ==')
  const boundary = await buildBoundaries()
  writeFileSync(
    new URL('../src/data/north-boundary.json', import.meta.url),
    JSON.stringify(boundary) + '\n',
  )
  console.log('north-boundary.json geschrieben\n')

  console.log('== Bahnstationen (Transitous/MOTIS) ==')
  const b = { minLat: 51.2, minLon: 6.4, maxLat: 55.2, maxLon: 14.6 }
  const midLat = (b.minLat + b.maxLat) / 2
  const [tileA, tileB] = await Promise.all([
    fetchStops({ ...b, maxLat: midLat + 0.05 }, 'Süd'),
    fetchStops({ ...b, minLat: midLat - 0.05 }, 'Nord'),
  ])
  const merged = [...tileA, ...tileB]
  const stations = dedupeStops(merged, boundary)
  writeFileSync(
    new URL('../src/data/north-stations.json', import.meta.url),
    JSON.stringify(stations) + '\n',
  )
  const bytes = JSON.stringify(stations).length
  console.log(`\nnorth-stations.json: ${stations.length} Stationen, ${(bytes / 1024).toFixed(0)} KB`)

  /* Statistik + Plausibilitätscheck */
  const byState = {}
  for (const s of stations) byState[s.st] = (byState[s.st] ?? 0) + 1
  console.log('Pro Bundesland:', JSON.stringify(byState))

  const find = (re) => stations.filter((s) => re.test(s.name))
  const hubs = {
    'Hamburg': /Hamburg Hauptbahnhof|^Hamburg Hbf/i,
    'Bremen': /^Bremen Hbf/i,
    'Hannover': /Hannover Hauptbahnhof/i,
    'Kiel': /^Kiel Hbf/i,
    'Rostock': /Rostock Hauptbahnhof/i,
    'Sylt': /Westerland/i,
    'Göttingen': /Göttingen/i,
    'Stralsund': /Stralsund Hauptbahnhof/i,
  }
  for (const [label, re] of Object.entries(hubs)) {
    const m = find(re)
    console.log(`  Hub ${label}: ${m.length ? 'OK (' + m[0].name + ')' : 'FEHLT!'}`)
  }
  const outsiders = ['Essen Hbf', 'Berlin Hauptbahnhof', 'Salzwedel', 'Tønder', 'Kassel', 'Magdeburg']
  for (const name of outsiders) {
    const m = stations.find((s) => fold(s.name) === fold(name))
    console.log(`  Ausgeschlossen ${name}: ${m ? 'FEHLER – drin!' : 'ok'}`)
  }
}

main().catch((e) => {
  console.error('FEHLER:', e)
  process.exit(1)
})
