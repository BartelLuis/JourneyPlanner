/* Strikte Validierung aller vom Client gesendeten Fahrtobjekte.
 * Whitelist-Ansatz: unbekannte Felder => Fehler. */

const MOJIBAKE_RE = /(Ã¤|Ã¶|Ã¼|ÃŸ|Â[\u0080-\u00BF]|Ã[\u0080-\u00BF])/

const MODES = new Set([
  'HIGHSPEED_RAIL',
  'LONG_DISTANCE',
  'NIGHT_RAIL',
  'REGIONAL_RAIL',
  'SUBURBAN',
  'SUBWAY',
  'TRAM',
  'BUS',
  'FERRY',
  'COACH',
  'OTHER',
  'WALK',
  'BIKE',
  'CAR',
  'TRANSIT',
  'RAIL',
])

const MAX_RIDES = 5000
const ID_RE = /^[A-Za-z0-9_-]{1,96}$/

const KNOWN_KEYS = new Set([
  'id',
  'savedAt',
  'date',
  'tripId',
  'line',
  'mode',
  'operator',
  'from',
  'to',
  'plannedDep',
  'actualDep',
  'plannedArr',
  'actualArr',
  'distanceKm',
  'approximate',
  'note',
])

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/

function cleanString(value, max, label, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) return { error: `${label} fehlt` }
    return { value: undefined }
  }
  if (typeof value !== 'string') return { error: `${label} muss ein String sein` }
  const trimmed = value.trim()
  if (required && !trimmed) return { error: `${label} darf nicht leer sein` }
  if (trimmed.length > max) return { error: `${label} ist zu lang (max. ${max} Zeichen)` }
  if (MOJIBAKE_RE.test(trimmed)) return { error: `${label} enthält ungültige Zeichen (Encoding-Fehler)` }
  return { value: trimmed || undefined }
}

function cleanIso(value, label, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) return { error: `${label} fehlt` }
    return { value: undefined }
  }
  if (typeof value !== 'string' || !ISO_RE.test(value) || Number.isNaN(Date.parse(value))) {
    return { error: `${label} ist kein gültiger ISO-Zeitstempel` }
  }
  return { value }
}

function cleanPoint(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { error: `${label} muss ein Objekt sein` }
  }
  const id = cleanString(value.id, 128, `${label}.id`)
  if (id.error) return id
  const name = cleanString(value.name, 160, `${label}.name`, { required: true })
  if (name.error) return name
  const lat = value.lat === undefined ? undefined : Number(value.lat)
  const lon = value.lon === undefined ? undefined : Number(value.lon)
  if (lat !== undefined && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
    return { error: `${label}.lat ist keine gültige Breite` }
  }
  if (lon !== undefined && (!Number.isFinite(lon) || lon < -180 || lon > 180)) {
    return { error: `${label}.lon ist keine gültige Länge` }
  }
  const unknown = Object.keys(value).filter((k) => !['id', 'name', 'lat', 'lon'].includes(k))
  if (unknown.length) return { error: `${label}: unbekannte Felder (${unknown.join(', ')})` }
  return {
    value: {
      ...(id.value !== undefined ? { id: id.value } : {}),
      name: name.value,
      ...(lat !== undefined ? { lat } : {}),
      ...(lon !== undefined ? { lon } : {}),
    },
  }
}

/** Validiert ein Ride-Objekt. Gibt {value} oder {error} zurück. */
export function validateRide(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'Fahrt muss ein Objekt sein' }
  }
  const unknown = Object.keys(raw).filter((k) => !KNOWN_KEYS.has(k))
  if (unknown.length) {
    return { error: `Unbekannte Felder: ${unknown.join(', ')}` }
  }

  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) {
    return { error: 'id fehlt oder enthält unzulässige Zeichen' }
  }
  const line = cleanString(raw.line, 60, 'Linie', { required: true })
  if (line.error) return line
  if (typeof raw.mode !== 'string' || !MODES.has(raw.mode)) {
    return { error: 'mode ist unbekannt' }
  }
  const savedAt = cleanIso(raw.savedAt, 'savedAt')
  if (savedAt.error) return savedAt
  const date = cleanIso(raw.date, 'date', { required: true })
  if (date.error) return date
  const tripId = cleanString(raw.tripId, 200, 'tripId')
  if (tripId.error) return tripId
  const operator = cleanString(raw.operator, 120, 'Betreiber')
  if (operator.error) return operator
  const note = cleanString(raw.note, 500, 'Notiz')
  if (note.error) return note
  const from = cleanPoint(raw.from, 'from')
  if (from.error) return from
  const to = cleanPoint(raw.to, 'to')
  if (to.error) return to
  for (const key of ['plannedDep', 'actualDep', 'plannedArr', 'actualArr']) {
    const iso = cleanIso(raw[key], key)
    if (iso.error) return iso
  }
  let distanceKm
  if (raw.distanceKm !== undefined && raw.distanceKm !== null) {
    distanceKm = Number(raw.distanceKm)
    if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 50000) {
      return { error: 'distanceKm muss zwischen 0 und 50000 liegen' }
    }
    distanceKm = Math.round(distanceKm * 10) / 10
  }
  if (raw.approximate !== undefined && typeof raw.approximate !== 'boolean') {
    return { error: 'approximate muss true/false sein' }
  }

  const value = {
    id: raw.id,
    line: line.value,
    mode: raw.mode,
    date: date.value,
    savedAt: savedAt.value ?? new Date().toISOString(),
    from: from.value,
    to: to.value,
  }
  if (tripId.value !== undefined) value.tripId = tripId.value
  if (operator.value !== undefined) value.operator = operator.value
  if (note.value !== undefined) value.note = note.value
  if (savedAt.value !== undefined) value.savedAt = savedAt.value
  if (raw.plannedDep !== undefined) value.plannedDep = raw.plannedDep
  if (raw.actualDep !== undefined) value.actualDep = raw.actualDep
  if (raw.plannedArr !== undefined) value.plannedArr = raw.plannedArr
  if (raw.actualArr !== undefined) value.actualArr = raw.actualArr
  if (distanceKm !== undefined) value.distanceKm = distanceKm
  if (raw.approximate !== undefined) value.approximate = raw.approximate
  return { value }
}

/** Validiert eine komplette Fahrtenliste (für PUT /api/rides). */
export function validateRideList(raw) {
  if (!Array.isArray(raw)) return { error: 'Body muss eine Liste sein' }
  if (raw.length > MAX_RIDES) return { error: `Maximal ${MAX_RIDES} Fahrten erlaubt` }
  const ids = new Set()
  const out = []
  for (const item of raw) {
    const result = validateRide(item)
    if (result.error) return result
    if (ids.has(result.value.id)) return { error: `Doppelte id: ${result.value.id}` }
    ids.add(result.value.id)
    out.push(result.value)
  }
  return { value: out }
}

export function rideIdFromPath(pathname) {
  const m = /^\/api\/rides\/([A-Za-z0-9_-]{1,96})$/.exec(pathname)
  return m ? m[1] : null
}

export { MAX_RIDES }
