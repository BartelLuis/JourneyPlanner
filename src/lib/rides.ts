import type { Ride } from './storage'

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new ApiError('Keine Verbindung zum Server.', 0)
  }
  const contentType = res.headers.get('content-type') ?? ''
  const data: unknown = contentType.includes('json')
    ? await res.json().catch(() => null)
    : null
  if (!res.ok) {
    const message =
      (data as { error?: string } | null)?.error ?? `Serverfehler (HTTP ${res.status})`
    throw new ApiError(message, res.status)
  }
  return data as T
}

export async function listRides(): Promise<Ride[]> {
  const data = await jsonFetch<{ rides?: Ride[] }>('/api/rides')
  return Array.isArray(data.rides) ? data.rides : []
}

/** Eintrag anlegen; gibt die neue Gesamtliste zurück. */
export async function createRide(ride: Ride): Promise<Ride[]> {
  const data = await jsonFetch<{ rides?: Ride[] }>('/api/rides', {
    method: 'POST',
    body: JSON.stringify(ride),
  })
  return Array.isArray(data.rides) ? data.rides : []
}

/** Gesamte Liste ersetzen (Import/Sync). */
export async function replaceRides(rides: Ride[]): Promise<Ride[]> {
  const data = await jsonFetch<{ rides?: Ride[] }>('/api/rides', {
    method: 'PUT',
    body: JSON.stringify(rides),
  })
  return Array.isArray(data.rides) ? data.rides : []
}

/** Einzelne Fahrt aktualisieren (vollständiges Objekt). */
export async function updateRide(ride: Ride): Promise<void> {
  await jsonFetch(`/api/rides/${encodeURIComponent(ride.id)}`, {
    method: 'PUT',
    body: JSON.stringify(ride),
  })
}

export async function deleteRide(id: string): Promise<void> {
  await jsonFetch(`/api/rides/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface MeInfo {
  username?: string
}

export async function fetchMe(): Promise<MeInfo | null> {
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin' })
    return res.ok ? ((await res.json()) as MeInfo) : null
  } catch {
    return null
  }
}

export async function logout(): Promise<void> {
  try {
    await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
  } catch {
    /* ignore */
  }
}
