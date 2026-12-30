import { useCallback, useEffect, useState } from 'react'
import type { Ride } from './storage'
import { createRide, deleteRide, listRides, replaceRides, updateRide } from './rides'

export interface RidesApi {
  rides: Ride[] | null
  error: unknown
  busy: boolean
  reload: () => Promise<void>
  add: (ride: Ride) => Promise<void>
  update: (ride: Ride) => Promise<void>
  remove: (id: string) => Promise<void>
  replaceAll: (rides: Ride[]) => Promise<void>
}

/** Server-gestützte Fahrtenliste (API, sessionStorage-frei). */
export function useRides(): RidesApi {
  const [rides, setRides] = useState<Ride[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setError(null)
    setBusy(true)
    try {
      setRides(await listRides())
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const add = useCallback(async (ride: Ride) => {
    setBusy(true)
    try {
      const all = await createRide(ride)
      setRides(all)
    } finally {
      setBusy(false)
    }
  }, [])

  const update = useCallback(async (ride: Ride) => {
    setBusy(true)
    try {
      await updateRide(ride)
      setRides((prev) =>
        prev ? prev.map((r) => (r.id === ride.id ? ride : r)) : [ride],
      )
    } finally {
      setBusy(false)
    }
  }, [])

  const remove = useCallback(async (id: string) => {
    setBusy(true)
    try {
      await deleteRide(id)
      setRides((prev) => (prev ? prev.filter((r) => r.id !== id) : prev))
    } finally {
      setBusy(false)
    }
  }, [])

  const replaceAll = useCallback(async (list: Ride[]) => {
    setBusy(true)
    try {
      const all = await replaceRides(list)
      setRides(all)
    } finally {
      setBusy(false)
    }
  }, [])

  return { rides, error, busy, reload, add, update, remove, replaceAll }
}
