export interface RouteInfo {
  path: string
  params: URLSearchParams
}

export function parseHash(): RouteInfo {
  const raw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash
  const clean = raw || '/'
  const q = clean.indexOf('?')
  const path = (q === -1 ? clean : clean.slice(0, q)) || '/'
  const params = new URLSearchParams(q === -1 ? '' : clean.slice(q + 1))
  return { path: path.startsWith('/') ? path : `/${path}`, params }
}

export function go(to: string): void {
  window.location.hash = to.startsWith('#') ? to.slice(1) : to
}

export const href = (to: string): string => `#${to}`

export function stationHref(
  id: string,
  extra: { name?: string; lat?: number; lon?: number } = {},
): string {
  const p = new URLSearchParams()
  if (extra.name) p.set('name', extra.name)
  if (extra.lat !== undefined) p.set('lat', String(extra.lat))
  if (extra.lon !== undefined) p.set('lon', String(extra.lon))
  const qs = p.toString()
  return `/station/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`
}

export function tripHref(
  tripId: string,
  extra: { stationId?: string; stationName?: string } = {},
): string {
  const p = new URLSearchParams()
  if (extra.stationId) p.set('s', extra.stationId)
  if (extra.stationName) p.set('sn', extra.stationName)
  return `/trip?tripId=${encodeURIComponent(tripId)}${p.size ? `&${p}` : ''}`
}
