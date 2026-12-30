import { useEffect, useMemo, useState } from 'react'
import { trip } from '../api/motis'
import type { Itinerary, Place } from '../api/types'
import LineBadge, { modeInfo } from '../components/LineBadge'
import { ErrorBox, Spinner } from '../components/Ui'
import { delayMinutes, fmtDelay, fmtDuration, fmtKm, fmtTime } from '../lib/format'
import { decodePolyline, haversineKm, pathKm } from '../lib/geo'
import { go } from '../lib/nav'
import { createRide, listRides } from '../lib/rides'
import type { Ride } from '../lib/storage'

interface StopRow {
  place: Place
  legIdx: number
}

const NON_TRANSIT = new Set(['WALK', 'BIKE', 'CAR', 'HGV', 'CAR_PARKING', 'CAR_DROPOFF', 'RENTAL', 'FLEX', 'ODM', 'RIDE_SHARING'])

function extractRows(data: Itinerary): StopRow[] {
  const out: StopRow[] = []
  data.legs.forEach((leg, idx) => {
    if (NON_TRANSIT.has(leg.mode)) return
    const local = [leg.from, ...(leg.intermediateStops ?? []), leg.to]
    for (const place of local) {
      const last = out[out.length - 1]
      const isDup =
        last &&
        ((place.stopId && last.place.stopId === place.stopId) ||
          (!place.stopId && last.place.name === place.name))
      if (isDup) continue
      out.push({ place, legIdx: idx })
    }
  })
  return out
}

function MiniMap({ points, fromIdx, toIdx }: { points: [number, number][]; fromIdx: number; toIdx: number }) {
  const path = useMemo(() => {
    if (points.length < 2) return null
    const lats = points.map((p) => p[0])
    const lons = points.map((p) => p[1])
    const minLat = Math.min(...lats)
    const maxLat = Math.max(...lats)
    const minLon = Math.min(...lons)
    const maxLon = Math.max(...lons)
    const w = 600
    const h = 300
    const pad = 24
    const dLat = Math.max(maxLat - minLat, 0.01)
    const dLon = Math.max(maxLon - minLon, 0.01)
    const project = (p: [number, number]): [number, number] => [
      pad + ((p[1] - minLon) / dLon) * (w - 2 * pad),
      h - pad - ((p[0] - minLat) / dLat) * (h - 2 * pad),
    ]
    const coords = points.map((p) => project(p).join(',')).join(' ')
    const fromPt = points[Math.min(fromIdx, points.length - 1)]
    const toPt = points[Math.min(toIdx, points.length - 1)]
    return {
      coords,
      from: project(fromPt),
      to: project(toPt),
      w,
      h,
    }
  }, [points, fromIdx, toIdx])

  if (!path) return null
  return (
    <div className="overflow-hidden rounded-2xl border border-edge bg-night">
      <svg viewBox={`0 0 ${path.w} ${path.h}`} className="block h-auto w-full">
        <polyline points={path.coords} fill="none" stroke="#ec0016" strokeWidth="2.5" strokeLinecap="round" opacity="0.9" />
        <circle cx={path.from[0]} cy={path.from[1]} r="5" fill="#fff" />
        <circle cx={path.to[0]} cy={path.to[1]} r="6" fill="#22c55e" />
      </svg>
    </div>
  )
}

export default function TripView({
  tripId,
  stationId,
  stationName,
}: {
  tripId: string
  stationId?: string
  stationName?: string
}) {
  const [itin, setItin] = useState<Itinerary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [fromIdx, setFromIdx] = useState(-1)
  const [toIdx, setToIdx] = useState(-1)
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [dupInfo, setDupInfo] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setItin(null)
    setSaved(false)
    setDupInfo(false)
    trip(tripId)
      .then((data) => {
        if (cancelled) return
        setItin(data)
        const rows = extractRows(data)
        let fi = rows.findIndex(
          (r) => (stationId && r.place.stopId === stationId) || (stationName && r.place.name === stationName),
        )
        if (fi === -1) fi = 0
        setFromIdx(fi)
        setToIdx(rows.length - 1)
      })
      .catch((e) => !cancelled && setError(e))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [tripId, stationId, stationName])

  const rows: StopRow[] = useMemo(() => (itin ? extractRows(itin) : []), [itin])

  const geometry = useMemo(() => {
    if (!itin) return [] as [number, number][]
    const pts: [number, number][] = []
    for (const leg of itin.legs) {
      if (NON_TRANSIT.has(leg.mode) || !leg.legGeometry?.points) continue
      const part = decodePolyline(leg.legGeometry.points, leg.legGeometry.precision ?? 5)
      for (const p of part) {
        const last = pts[pts.length - 1]
        if (last && last[0] === p[0] && last[1] === p[1]) continue
        pts.push(p)
      }
    }
    return pts
  }, [itin])

  const mainLeg = useMemo(() => {
    if (!itin || fromIdx === -1) return null
    const row = itin.legs[rows[fromIdx]?.legIdx ?? 0]
    if (row && !NON_TRANSIT.has(row.mode)) return row
    return itin.legs.find((l) => !NON_TRANSIT.has(l.mode)) ?? null
  }, [itin, rows, fromIdx])

  const fromPlace = fromIdx >= 0 && fromIdx < rows.length ? rows[fromIdx].place : null
  const toPlace = toIdx >= 0 && toIdx < rows.length ? rows[toIdx].place : null

  const selection = useMemo(() => {
    const dep = fromPlace?.departure ?? fromPlace?.scheduledDeparture
    const arr = toPlace?.arrival ?? toPlace?.scheduledArrival
    const schedDep = fromPlace?.scheduledDeparture
    const schedArr = toPlace?.scheduledArrival
    const delayDep = delayMinutes(schedDep, dep)
    const delayArr = delayMinutes(schedArr, arr)
    const coords = rows
      .slice(fromIdx === -1 ? 0 : fromIdx, toIdx === -1 ? rows.length : toIdx + 1)
      .map((r) => [r.place.lat, r.place.lon] as [number, number])
      .filter(([la, lo]) => Number.isFinite(la) && Number.isFinite(lo))
    let km = pathKm(coords)
    let approximate = false
    if (km === 0 && fromPlace && toPlace) {
      km = haversineKm(fromPlace.lat, fromPlace.lon, toPlace.lat, toPlace.lon)
      approximate = true
    }
    const durationMin =
      dep && arr ? Math.round((new Date(arr).getTime() - new Date(dep).getTime()) / 60000) : null
    const schedDurationMin =
      schedDep && schedArr
        ? Math.round((new Date(schedArr).getTime() - new Date(schedDep).getTime()) / 60000)
        : durationMin
    return { dep, arr, schedDep, schedArr, delayDep, delayArr, km, approximate, durationMin, schedDurationMin }
  }, [rows, fromIdx, toIdx, fromPlace, toPlace])

  const line = mainLeg?.displayName ?? mainLeg?.tripShortName ?? mainLeg?.routeShortName ?? ''
  const mode = mainLeg?.mode ?? 'OTHER'
  const operator = mainLeg?.agencyName
  const tripCancelled = itin?.legs.some((l) => l.cancelled) ?? false

  const saveRide = async () => {
    if (!fromPlace || !toPlace || !mainLeg) return
    setSaveError(null)
    try {
      const existing = (await listRides()).some(
        (r) =>
          r.tripId === tripId &&
          r.from.name === fromPlace.name &&
          r.to.name === toPlace.name,
      )
      if (existing) {
        setDupInfo(true)
        return
      }
      const ride: Ride = {
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
        date: selection.schedDep ?? new Date().toISOString(),
        tripId,
        line: (mainLeg.routeShortName ?? mainLeg.tripShortName ?? mainLeg.displayName ?? '').trim() || modeInfo(mode).short,
        mode,
        operator,
        from: { id: fromPlace.stopId, name: fromPlace.name, lat: fromPlace.lat, lon: fromPlace.lon },
        to: { id: toPlace.stopId, name: toPlace.name, lat: toPlace.lat, lon: toPlace.lon },
        plannedDep: selection.schedDep,
        actualDep: selection.dep,
        plannedArr: selection.schedArr,
        actualArr: selection.arr,
        distanceKm: Math.round(selection.km * 10) / 10,
        approximate: selection.approximate || undefined,
        note: note.trim() || undefined,
      }
      setSaving(true)
      await createRide(ride)
      setSaved(true)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Fahrt konnte nicht gespeichert werden')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {error !== null && !loading && <ErrorBox error={error} />}
      {loading && <Spinner label="Lade Zuglauf …" />}

      {!loading && itin && (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-edge bg-panel p-4">
            <LineBadge mode={mode} line={mainLeg?.routeShortName ?? line} />
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-xl font-bold text-white">
                {line || 'Zugfahrt'}
                {operator && <span className="truncate text-xs font-normal text-mist">{operator}</span>}
              </h1>
              <p className="text-xs text-mist">
                {rows[0]?.place.name} → {rows[rows.length - 1]?.place.name} · {rows.length} Halte
              </p>
            </div>
            {tripCancelled && (
              <span className="rounded-lg bg-late/20 px-2 py-1 text-xs font-bold text-red-200">Zug fällt aus</span>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <div className="overflow-hidden rounded-2xl border border-edge bg-panel">
              {rows.map((row, i) => {
                const isEnd = i === rows.length - 1
                const when = row.place.departure ?? row.place.scheduledDeparture
                const sched = row.place.scheduledDeparture
                const arr = row.place.arrival ?? row.place.scheduledArrival
                const delay = delayMinutes(sched, when)
                const cancelled = row.place.cancelled
                const inRange = i >= fromIdx && i <= toIdx && fromIdx !== -1 && toIdx !== -1
                const showArr = isEnd || (toIdx === i && arr)
                const showDep = !isEnd && when
                return (
                  <div
                    key={`${row.place.stopId ?? row.place.name}-${i}`}
                    className={`flex items-center gap-3 border-b border-edge/40 px-4 py-2.5 ${
                      i >= fromIdx && i <= toIdx && fromIdx !== -1 && toIdx !== -1 ? 'bg-brand/5' : ''
                    }`}
                  >
                    <div className="num w-14 shrink-0 text-right">
                      {showDep && (
                        <>
                          {delay !== null && delay > 0 && sched && (
                            <span className="block text-[10px] text-mist line-through">{fmtTime(sched)}</span>
                          )}
                          <span
                            className={`block font-semibold ${
                              cancelled ? 'text-late line-through' : delay !== null && delay > 3 ? 'text-late' : 'text-white'
                            }`}
                          >
                            {fmtTime(when)}
                          </span>
                          {delay !== null && delay > 0 && (
                            <span className="block text-[10px] text-late">+{delay}</span>
                          )}
                        </>
                      )}
                      {!showDep && showArr && (
                        <span className={`block font-semibold ${cancelled ? 'text-late line-through' : 'text-white'}`}>
                          an {fmtTime(arr)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        cancelled ? 'bg-late' : i === fromIdx ? 'bg-white ring-4 ring-white/20' : i === toIdx ? 'bg-ok ring-4 ring-ok/20' : 'bg-edge'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm ${
                          cancelled ? 'text-mist line-through' : inRange ? 'text-white' : 'text-white/70'
                        }`}
                      >
                        {row.place.name}
                      </p>
                      {row.place.track && (
                        <p className="text-[11px] text-mist">Gl. {row.place.track}</p>
                      )}
                    </div>
                    {cancelled && (
                      <span className="shrink-0 rounded bg-late/20 px-1.5 py-0.5 text-[10px] font-bold text-red-200">
                        Halt entfällt
                      </span>
                    )}
                    <label className="shrink-0">
                      <span className="text-[10px] text-mist">Einstieg</span>
                      <input
                        type="radio"
                        name="from"
                        aria-label={`Einstieg: ${row.place.name}`}
                        checked={fromIdx === i}
                        onChange={() => {
                          setFromIdx(i)
                          setSaved(false)
                          setDupInfo(false)
                          if (toIdx <= i) setToIdx(i)
                        }}
                        className="ml-1 accent-[#ec0016]"
                      />
                    </label>
                    <label className="shrink-0">
                      <span className="text-[10px] text-mist">Ausstieg</span>
                      <input
                        type="radio"
                        name="to"
                        aria-label={`Ausstieg: ${row.place.name}`}
                        checked={toIdx === i}
                        onChange={() => {
                          setToIdx(i)
                          setSaved(false)
                          setDupInfo(false)
                          if (fromIdx === -1 || fromIdx >= i) setFromIdx(Math.max(0, i - 1))
                        }}
                        className="ml-1 accent-ok"
                      />
                    </label>
                  </div>
                )
              })}
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl border border-brand/40 bg-brand/10 p-4">
                <h2 className="text-sm font-bold uppercase tracking-wide text-brand-soft">Fahrt tracken</h2>
                <p className="mt-2 text-xs text-mist">
                  {fromPlace?.name} → {toPlace?.name}
                </p>
                <dl className="num mt-3 space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-mist">Abfahrt</dt>
                    <dd className="font-semibold text-white">
                      {fmtTime(selection.schedDep)}{' '}
                      {selection.delayDep !== null && selection.delayDep > 0 && (
                        <span className="text-late">(+{selection.delayDep})</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-mist">Ankunft</dt>
                    <dd className="font-semibold text-white">
                      {fmtTime(selection.schedArr)}{' '}
                      {selection.delayArr !== null && selection.delayArr > 0 && (
                        <span className="text-late">(+{selection.delayArr})</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-mist">Distanz</dt>
                    <dd className="font-semibold text-white">
                      {fmtKm(selection.km)}
                      {selection.approximate && <span className="text-[10px] text-mist"> (Luftlinie)</span>}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-mist">Fahrzeit</dt>
                    <dd className="font-semibold text-white">
                      {selection.durationMin !== null ? fmtDuration(selection.durationMin) : '–'}
                    </dd>
                  </div>
                </dl>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Notiz (z. B. Sitzplatz, Grund der Fahrt) …"
                  className="mt-3 w-full rounded-xl border border-edge bg-night px-3 py-2 text-sm text-white outline-none placeholder:text-mist/60 focus:border-brand/60"
                />
                <button
                  type="button"
                  onClick={() => void saveRide()}
                  disabled={!fromPlace || !toPlace || saved || saving}
                  className="mt-3 w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-40"
                >
                  {saved ? 'Gespeichert ✓' : saving ? 'Speichern …' : 'Fahrt merken'}
                </button>
                {saveError && (
                  <p className="mt-2 rounded-lg bg-late/15 px-3 py-2 text-xs text-red-200">{saveError}</p>
                )}
                {saved && (
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => go('/rides')}
                      className="flex-1 rounded-xl border border-edge px-3 py-2 text-xs font-semibold text-white hover:bg-panel2"
                    >
                      Zu meinen Fahrten
                    </button>
                    <button
                      type="button"
                      onClick={() => go('/stats')}
                      className="flex-1 rounded-xl border border-edge px-3 py-2 text-xs font-semibold text-white hover:bg-panel2"
                    >
                      Statistik ansehen
                    </button>
                  </div>
                )}
                {dupInfo && (
                  <p className="mt-2 rounded-lg bg-warn/15 px-3 py-2 text-xs text-amber-200">
                    Diese Fahrt ist bereits in deiner Liste.
                  </p>
                )}
                {selection.delayDep !== null && (
                  <p className="mt-2 text-[11px] text-mist">
                    Startverspätung: {fmtDelay(selection.delayDep)}
                  </p>
                )}
              </div>
              {geometry.length > 1 && <MiniMap points={geometry} fromIdx={fromIdx} toIdx={toIdx} />}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
