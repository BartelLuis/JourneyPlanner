import type { Itinerary, Match, PlanResponse, Place, StopTimesResponse, TripSegment } from './types'

const DEFAULT_BASE = 'https://api.transitous.org/api'

export class ApiError extends Error {
  status: number
  body: unknown

  constructor(message: string, status = 0, body: unknown = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export function apiBase(): string {
  try {
    return localStorage.getItem('jp.apiBase') || DEFAULT_BASE
  } catch {
    return DEFAULT_BASE
  }
}

/** Setzt den API-Endpunkt. Sicherheitsprüfung: nur https:// oder localhost. */
export function setApiBase(url: string): void {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (trimmed === '' || trimmed === DEFAULT_BASE) {
    try {
      localStorage.removeItem('jp.apiBase')
    } catch {
      /* ignore */
    }
    return
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Ungültige URL.')
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1'
  if (parsed.protocol !== 'https:' && !local) {
    throw new Error('Aus Sicherheitsgründen sind nur https://-Adressen (oder localhost) erlaubt.')
  }
  try {
    localStorage.setItem('jp.apiBase', trimmed)
  } catch {
    /* ignore */
  }
}

type ParamValue = string | number | boolean | undefined
type Params = Record<string, ParamValue>

async function get<T>(path: string, params: Params, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') qs.set(key, String(value))
  }
  const url = `${apiBase().replace(/\/+$/, '')}${path}?${qs.toString()}`
  let res: Response
  try {
    res = await fetch(url, { signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError('Keine Verbindung zum Fahrplan-Server (Transitous).')
  }
  if (!res.ok) {
    let body: unknown = null
    try {
      body = await res.json()
    } catch {
      /* ignore */
    }
    const msg =
      (body as { message?: string } | null)?.message ||
      `Serverfehler ${res.status} bei ${path}`
    throw new ApiError(msg, res.status, body)
  }
  return (await res.json()) as T
}

/* ------------------------------------------------------------------ */
/* Geocode / Stationssuche                                             */

const geocodeCache = new Map<string, Match[]>()

export async function geocode(
  text: string,
  opts: { num?: number; placeBias?: string; signal?: AbortSignal } = {},
): Promise<Match[]> {
  const key = `${text}|${opts.placeBias ?? ''}`
  const cached = geocodeCache.get(key)
  if (cached) return cached
  const out = await get<Match[]>(
    '/v1/geocode',
    {
      text,
      numResults: opts.num ?? 8,
      type: 'STOP',
      place: opts.placeBias,
      placeBias: opts.placeBias ? 3 : undefined,
    },
    opts.signal,
  )
  if (geocodeCache.size > 400) geocodeCache.clear()
  geocodeCache.set(key, out)
  return out
}

/* ------------------------------------------------------------------ */
/* Abfahrten / Ankünfte                                               */

export async function stoptimes(
  params: {
    stopId?: string
    center?: string
    arriveBy?: boolean
    n?: number
    mode?: string
    time?: string
    pageCursor?: string
    signal?: AbortSignal
  },
): Promise<StopTimesResponse> {
  return get<StopTimesResponse>(
    '/v6/stoptimes',
    {
      stopId: params.stopId,
      center: params.center,
      radius: params.center ? 500 : undefined,
      arriveBy: params.arriveBy,
      n: params.n ?? 20,
      mode: params.mode ?? 'RAIL',
      time: params.time,
      pageCursor: params.pageCursor,
    },
    params.signal,
  )
}

/* ------------------------------------------------------------------ */
/* Zugfahrt (Stopps, Echtzeit, Geometrie)                              */

export async function trip(tripId: string, signal?: AbortSignal): Promise<Itinerary> {
  return get<Itinerary>(
    '/v6/trip',
    { tripId, detailedLegs: true, joinInterlinedLegs: true },
    signal,
  )
}

/* ------------------------------------------------------------------ */
/* Reiseplaner                                                         */

export async function plan(
  params: {
    from: string
    to: string
    time?: string
    arriveBy?: boolean
    pageCursor?: string
    numItineraries?: number
    signal?: AbortSignal
  },
): Promise<PlanResponse> {
  return get<PlanResponse>(
    '/v6/plan',
    {
      fromPlace: params.from,
      toPlace: params.to,
      time: params.time,
      arriveBy: params.arriveBy,
      pageCursor: params.pageCursor,
      numItineraries: params.numItineraries ?? 5,
      mode: 'WALK',
      preTransitMode: 'WALK',
      postTransitMode: 'WALK',
      detailedLegs: false,
      joinInterlinedLegs: true,
    },
    params.signal,
  )
}

/* ------------------------------------------------------------------ */
/* Karte: Haltestellen im Bereich (bbox)                               */

export async function mapStops(
  params: {
    minLat: number
    minLon: number
    maxLat: number
    maxLon: number
    modes?: string
    signal?: AbortSignal
  },
): Promise<Place[]> {
  return get<Place[]>(
    '/v6/map/stops',
    {
      min: `${params.minLat},${params.minLon}`,
      max: `${params.maxLat},${params.maxLon}`,
      grouped: true,
      modes: params.modes ?? 'RAIL',
    },
    params.signal,
  )
}

/* ------------------------------------------------------------------ */
/* Karte: Fahrten im Bereich (bbox) – Radar                            */

export async function mapTrips(
  params: {
    minLat: number
    minLon: number
    maxLat: number
    maxLon: number
    zoom: number
    startTime: string
    endTime: string
    precision?: number
    signal?: AbortSignal
  },
): Promise<TripSegment[]> {
  return get<TripSegment[]>(
    '/v6/map/trips',
    {
      zoom: params.zoom,
      min: `${params.minLat},${params.minLon}`,
      max: `${params.maxLat},${params.maxLon}`,
      startTime: params.startTime,
      endTime: params.endTime,
      precision: params.precision ?? (params.zoom >= 11 ? 5 : params.zoom >= 8 ? 4 : 3),
    },
    params.signal,
  )
}
