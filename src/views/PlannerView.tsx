import { useState } from 'react'
import { plan } from '../api/motis'
import type { Itinerary, PlanResponse } from '../api/types'
import LineBadge from '../components/LineBadge'
import StopSearch, { type StationPick } from '../components/StopSearch'
import { ErrorBox, Spinner } from '../components/Ui'
import { delayMinutes, fmtDate, fmtDuration, fmtTime } from '../lib/format'
import { go, tripHref } from '../lib/nav'

function localInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function LegRow({ leg }: { leg: Itinerary['legs'][number] }) {
  const isTransit = !['WALK', 'BIKE', 'CAR', 'RENTAL'].includes(leg.mode)
  const delay = delayMinutes(leg.scheduledStartTime, leg.startTime)
  const line = leg.routeShortName ?? leg.tripShortName ?? leg.displayName ?? ''
  return (
    <div className="flex items-center gap-3 rounded-xl border border-edge/60 bg-panel2/60 px-3 py-2">
      <LineBadge mode={leg.mode} line={isTransit ? line : undefined} compact />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-white">
          {leg.from?.name} → {leg.to?.name}
        </p>
        <p className="truncate text-[11px] text-mist">
          {fmtTime(leg.scheduledStartTime)}–{fmtTime(leg.scheduledEndTime)}
          {delay !== null && delay > 0 && <span className="text-late"> (+{delay} Min.)</span>}
          {leg.tripId && isTransit && (
            <>
              {' · '}
              <a
                className="text-sky-300 hover:underline"
                href={`#${tripHref(leg.tripId, { stationId: leg.from?.stopId, stationName: leg.from?.name })}`}
              >
                Details &amp; tracken
              </a>
            </>
          )}
          {!isTransit && leg.duration && <>{` ${Math.round(leg.duration / 60)} Min. Fußweg`}</>}
        </p>
      </div>
    </div>
  )
}

export default function PlannerView() {
  const [from, setFrom] = useState<StationPick | null>(null)
  const [to, setTo] = useState<StationPick | null>(null)
  const [when, setWhen] = useState(localInputValue(new Date()))
  const [result, setResult] = useState<PlanResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingCursor, setLoadingCursor] = useState<'prev' | 'next' | null>(null)
  const [error, setError] = useState<unknown>(null)

  const search = async (cursor?: string, which?: 'prev' | 'next') => {
    if (!from || !to) return
    setLoading(cursor ? false : true)
    setLoadingCursor(which ?? null)
    setError(null)
    try {
      const resp = await plan({
        from: from.id!,
        to: to.id!,
        time: new Date(when).toISOString(),
        pageCursor: cursor,
        numItineraries: 5,
      })
      setResult(resp)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
      setLoadingCursor(null)
    }
  }

  const itineraries = result?.itineraries ?? []

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white">Reiseplaner</h1>
        <p className="text-sm text-mist">
          Verbindungen überall in Deutschland – anschließend direkt als Fahrt tracken.
        </p>
      </div>

      <div className="grid gap-3 rounded-2xl border border-edge bg-panel p-4 md:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-mist">Von</label>
          {from ? (
            <div className="flex items-center justify-between rounded-2xl border border-brand/50 bg-brand/10 px-4 py-3">
              <span className="truncate text-sm text-white">{from.name}</span>
              <button type="button" onClick={() => setFrom(null)} className="ml-2 text-xs text-mist hover:text-white">
                ✕
              </button>
            </div>
          ) : (
            <StopSearch onSelect={setFrom} placeholder="Startbahnhof …" />
          )}
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-mist">Nach</label>
          {to ? (
            <div className="flex items-center justify-between rounded-2xl border border-brand/50 bg-brand/10 px-4 py-3">
              <span className="truncate text-sm text-white">{to.name}</span>
              <button type="button" onClick={() => setTo(null)} className="ml-2 text-xs text-mist hover:text-white">
                ✕
              </button>
            </div>
          ) : (
            <StopSearch onSelect={setTo} placeholder="Zielbahnhof …" />
          )}
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-mist">
              Abfahrt
            </label>
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="num w-full rounded-2xl border border-edge bg-night px-4 py-3 text-sm text-white outline-none focus:border-brand/60"
            />
          </div>
          <button
            type="button"
            onClick={() => setWhen(localInputValue(new Date()))}
            className="rounded-2xl border border-edge px-3 py-3 text-xs font-semibold text-mist hover:text-white"
          >
            Jetzt
          </button>
        </div>
        <div className="flex items-end">
          <button
            type="button"
            disabled={!from || !to}
            onClick={() => void search()}
            className="w-full rounded-2xl bg-brand px-4 py-3 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-40"
          >
            Verbindungen suchen
          </button>
        </div>
      </div>

      {error !== null && !loading && <ErrorBox error={error} retry={() => void search()} />}
      {loading && <Spinner label="Suche Verbindungen …" />}

      {!loading && result && (
        <div className="space-y-3">
          {result.from && (
            <p className="text-xs text-mist">
              {result.from.name} → {result.to?.name}
            </p>
          )}
          {itineraries.length === 0 && (
            <p className="rounded-2xl border border-dashed border-edge px-4 py-8 text-center text-sm text-mist">
              Keine passenden Verbindungen gefunden (Zeitfenster vergrößern?).
            </p>
          )}
          {itineraries.map((it) => (
            <div key={it.id ?? `${it.startTime}-${it.legs?.[0]?.tripId}`} className="rounded-2xl border border-edge bg-panel p-4">
              <div className="num mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-lg font-bold text-white">
                  {fmtTime(it.startTime)} – {fmtTime(it.endTime)}
                </span>
                <span className="text-sm text-mist">{fmtDate(it.startTime ?? it.endTime ?? '')}</span>
                <span className="rounded-lg bg-edge/70 px-2 py-0.5 text-xs font-semibold text-white">
                  {it.transfers === 0 ? 'direkt' : `${it.transfers}× umsteigen`}
                </span>
                <span className="text-xs text-mist">
                  Fahrzeit {fmtDuration(Math.round((it.duration ?? 0) / 60))}
                </span>
              </div>
              <div className="space-y-2">
                {it.legs.map((leg, i) => (
                  <LegRow key={i} leg={leg} />
                ))}
              </div>
            </div>
          ))}
          <div className="flex justify-center gap-2">
            {result.previousPageCursor && (
              <button
                type="button"
                disabled={loadingCursor !== null}
                onClick={() => void search(result.previousPageCursor!, 'prev')}
                className="rounded-xl border border-edge bg-panel px-4 py-2 text-sm font-semibold text-mist hover:text-white"
              >
                Frühere
              </button>
            )}
            {result.nextPageCursor && (
              <button
                type="button"
                disabled={loadingCursor !== null}
                onClick={() => void search(result.nextPageCursor!, 'next')}
                className="rounded-xl border border-edge bg-panel px-4 py-2 text-sm font-semibold text-mist hover:text-white"
              >
                Spätere Verbindungen
              </button>
            )}
          </div>
          <p className="text-center text-[11px] text-mist">
            Tipp: Linie anklicken und unter „Details &amp; tracken“ als Fahrt speichern.{' '}
            <button type="button" className="text-sky-300 hover:underline" onClick={() => go('/rides')}>
              Meine Fahrten
            </button>
          </p>
        </div>
      )}
    </div>
  )
}
