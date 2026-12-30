import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, geocode, stoptimes } from '../api/motis'
import type { StopTime } from '../api/types'
import LineBadge from '../components/LineBadge'
import { ErrorBox, Spinner, StateChip } from '../components/Ui'
import { dayKey, delayMinutes, fmtDate, fmtTime } from '../lib/format'
import { stateOf } from '../lib/geo'
import { addRecentStation } from '../lib/storage'

interface Row extends StopTime {
  when: string
  sched: string
  delay: number | null
}

function toRow(st: StopTime, direction: 'dep' | 'arr'): Row | null {
  const when = direction === 'dep' ? st.place.departure : st.place.arrival
  const sched = direction === 'dep' ? st.place.scheduledDeparture : st.place.scheduledArrival
  if (!when && !sched) return null
  if (st.pickupDropoffType === 'NOT_ALLOWED' && !st.cancelled) return null
  return {
    ...st,
    when: when ?? sched ?? '',
    sched: sched ?? '',
    delay: delayMinutes(sched, when),
  }
}

export default function StationView({
  stopId,
  name,
  lat,
  lon,
}: {
  stopId: string
  name?: string
  lat?: string
  lon?: string
}) {
  const [direction, setDirection] = useState<'dep' | 'arr'>('dep')
  const [allModes, setAllModes] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [placeName, setPlaceName] = useState(name ?? stopId)
  const [state, setState] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [auto, setAuto] = useState(true)

  const resolvedRef = useRef<string>(stopId)
  const resolvedTriedRef = useRef(false)
  const recentKeyRef = useRef('')
  const numLat = lat !== undefined ? Number(lat) : undefined
  const numLon = lon !== undefined ? Number(lon) : undefined

  const load = useCallback(
    async (pageCursor?: string) => {
      setLoading(pageCursor ? false : true)
      setLoadingMore(Boolean(pageCursor))
      setError(null)
      try {
        const fetchOnce = async (): Promise<ReturnType<typeof stoptimes>> =>
          stoptimes({
            stopId: resolvedRef.current,
            arriveBy: direction === 'arr',
            mode: allModes ? 'TRANSIT' : 'RAIL',
            n: 25,
            pageCursor,
          })
        let resp
        try {
          resp = await fetchOnce()
        } catch (e) {
          if (e instanceof ApiError && e.status === 404 && name && !resolvedTriedRef.current) {
            resolvedTriedRef.current = true
            const matches = await geocode(name, {
              num: 10,
              placeBias: numLat !== undefined && numLon !== undefined ? `${numLat},${numLon}` : undefined,
            })
            if (!matches.length) throw e
            const pick =
              numLat !== undefined && numLon !== undefined
                ? matches.reduce((best, m) =>
                    Math.hypot(m.lat - numLat, m.lon - numLon) <
                    Math.hypot(best.lat - numLat, best.lon - numLon)
                      ? m
                      : best,
                  )
                : matches[0]
            resolvedRef.current = pick.id
            resp = await fetchOnce()
          } else {
            throw e
          }
        }
        const fresh = resp.stopTimes
          .map((st) => toRow(st, direction))
          .filter((r): r is Row => r !== null)
        setRows((old) => {
          if (!pageCursor) return fresh
          const merged = [...old, ...fresh]
          const seen = new Set<string>()
          return merged.filter((r) => {
            const key = r.tripId + r.when
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
        })
        setCursor(resp.nextPageCursor ?? null)
        if (!pageCursor) {
          setPlaceName(resp.place.name ?? placeName)
          const plat = resp.place
          if (plat.lat !== undefined && plat.lon !== undefined) {
            setState(stateOf(plat.lat, plat.lon))
            const key = `${resolvedRef.current}|${plat.name}`
            if (recentKeyRef.current !== key) {
              recentKeyRef.current = key
              addRecentStation({
                id: resolvedRef.current,
                name: plat.name,
                lat: plat.lat,
                lon: plat.lon,
              })
            }
          }
        }
      } catch (e) {
        setError(e)
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [direction, allModes, name, numLat, numLon, placeName],
  )

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => void load(), 45000)
    return () => clearInterval(t)
  }, [auto, load])

  const groups: { day: string; rows: Row[] }[] = []
  for (const row of rows) {
    const day = dayKey(row.when)
    const last = groups[groups.length - 1]
    if (last?.day === day) last.rows.push(row)
    else groups.push({ day, rows: [row] })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2 flex-wrap">
            {placeName}
            {state && <StateChip state={state} />}
          </h1>
          <p className="text-xs text-mist mt-0.5 break-all">{resolvedRef.current}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-edge bg-panel p-1">
            {(['dep', 'arr'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                  direction === d ? 'bg-brand text-white' : 'text-mist hover:text-white'
                }`}
              >
                {d === 'dep' ? 'Abfahrten' : 'Ankünfte'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setAllModes((v) => !v)}
            title="Auch Busse, Trams und Fähren anzeigen"
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              allModes
                ? 'border-brand/60 bg-brand/15 text-white'
                : 'border-edge bg-panel text-mist hover:text-white'
            }`}
          >
            {allModes ? 'Alle Verkehrsmittel' : 'Nur Züge'}
          </button>
          <button
            type="button"
            onClick={() => setAuto((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              auto ? 'border-ok/50 bg-ok/15 text-white' : 'border-edge bg-panel text-mist hover:text-white'
            }`}
          >
            {auto ? 'Auto-Update' : 'Pausiert'}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-xl border border-edge bg-panel px-3 py-1.5 text-xs font-semibold text-mist hover:text-white"
          >
            Aktualisieren
          </button>
        </div>
      </div>

      {error !== null && !loading && <ErrorBox error={error} retry={() => void load()} />}
      {loading && <Spinner label="Lade Fahrplan …" />}

      {!loading && error === null && (
        <div className="overflow-hidden rounded-2xl border border-edge bg-panel">
          {groups.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-mist">
              Keine Fahrten gefunden – evtl. ist hier gerade Betriebspause.
            </p>
          )}
          {groups.map((group) => (
            <div key={group.day}>
              <div className="num border-b border-edge/60 bg-panel2/70 px-4 py-1.5 text-xs font-semibold text-mist">
                {fmtDate(group.rows[0].when)}
              </div>
              {group.rows.map((row) => {
                const line = row.routeShortName ?? row.displayName ?? row.tripShortName ?? ''
                const track = row.place.track ?? row.place.scheduledTrack ?? ''
                const cancelled = row.cancelled || row.tripCancelled
                return (
                  <a
                    key={`${row.tripId}|${row.when}|${row.place.stopId ?? row.place.name}`}
                    href={`#/trip?tripId=${encodeURIComponent(row.tripId)}&s=${encodeURIComponent(
                      row.place.stopId ?? '',
                    )}&sn=${encodeURIComponent(row.place.name)}`}
                    className="flex items-center gap-3 border-b border-edge/40 px-4 py-2.5 transition hover:bg-panel2/70"
                  >
                    <div className="num w-16 shrink-0 text-right">
                      {row.delay !== null && row.delay > 0 ? (
                        <>
                          <span className="block text-xs text-mist line-through">{fmtTime(row.sched)}</span>
                          <span className={`block font-semibold ${row.delay > 3 ? 'text-late' : 'text-warn'}`}>
                            {fmtTime(row.when)}
                          </span>
                        </>
                      ) : (
                        <span className={`block font-semibold ${cancelled ? 'text-late line-through' : 'text-white'}`}>
                          {fmtTime(row.when)}
                        </span>
                      )}
                      {row.delay !== null && row.delay > 0 && (
                        <span className="block text-[10px] text-late">+{row.delay} Min.</span>
                      )}
                    </div>
                    <LineBadge mode={row.mode} line={line} cancelled={cancelled} />
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-sm ${cancelled ? 'text-mist line-through' : 'text-white'}`}>
                        {row.headsign || row.tripTo?.name || ''}
                      </p>
                      <p className="truncate text-[11px] text-mist">
                        {row.agencyName ?? ''}
                        {cancelled && <span className="ml-1 font-semibold text-late">Fahrt entfällt</span>}
                      </p>
                    </div>
                    {track && (
                      <span className="num shrink-0 rounded-lg border border-edge bg-night px-2 py-1 text-xs text-mist">
                        Gl. {track}
                      </span>
                    )}
                    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-mist/60" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </a>
                )
              })}
            </div>
          ))}
          {cursor && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void load(cursor)}
              className="w-full px-4 py-3 text-sm font-semibold text-mist transition hover:bg-panel2 hover:text-white"
            >
              {loadingMore ? 'Lade …' : 'Spätere Fahrten laden'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
