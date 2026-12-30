import { useState } from 'react'
import StopSearch, { type StationPick } from '../components/StopSearch'
import LineBadge from '../components/LineBadge'
import { StatCard, EmptyHint } from '../components/Ui'
import { fmtDateFull } from '../lib/format'
import { getStations, searchStations } from '../lib/catalog'
import { go, stationHref } from '../lib/nav'
import { loadRecentStations, type Ride } from '../lib/storage'
import { totals } from '../lib/stats'
import { useRides } from '../lib/useRides'

const QUICK: { term: string; label: string }[] = [
  { term: 'Hamburg Hauptbahnhof', label: 'Hamburg Hbf' },
  { term: 'Bremen Hbf', label: 'Bremen' },
  { term: 'Hannover Hauptbahnhof', label: 'Hannover' },
  { term: 'Kiel Hbf', label: 'Kiel' },
  { term: 'Lübeck', label: 'Lübeck' },
  { term: 'Rostock', label: 'Rostock' },
]

export default function HomeView() {
  const { rides: ridesOrNull } = useRides()
  const rides: Ride[] = ridesOrNull ?? []
  const [recents] = useState(loadRecentStations)
  const t = totals(rides)

  const openStation = (pick: StationPick) => {
    if (pick.id) go(stationHref(pick.id, { name: pick.name, lat: pick.lat, lon: pick.lon }))
  }

  return (
    <div className="space-y-8">
      <section className="rounded-3xl border border-edge bg-panel/70 p-6 sm:p-8">
        <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
          Tracke deine <span className="text-brand">Zugfahrten</span> in Deutschland
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-mist sm:text-base">
          Echte Fahrplandaten &amp; Echtzeit-Verspätungen via{' '}
          <a href="https://transitous.org" target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">
            Transitous
          </a>{' '}
          (kostenlose, offene API). Bahnhofstafel, Zugläufe, Live-Karte – Norddeutschland komplett
          gelistet, der Rest Deutschlands über die Suche.
        </p>
        <div className="mt-6 max-w-xl">
          <StopSearch onSelect={openStation} autoFocus placeholder="Bahnhof suchen (z. B. Hamburg Hbf) …" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {QUICK.map((q) => (
            <button
              key={q.term}
              type="button"
              onClick={() => {
                void (async () => {
                  const { stations } = await getStations()
                  const hit = searchStations(stations, q.term, 1)[0]
                  if (hit) openStation({ id: hit.id, name: hit.name, lat: hit.lat, lon: hit.lon })
                  else openStation({ name: q.term })
                })()
              }}
              className="rounded-full border border-edge bg-panel2 px-3.5 py-1.5 text-xs font-semibold text-mist transition hover:border-brand/60 hover:text-white"
            >
              {q.label}
            </button>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Getrackte Fahrten" value={t.rides} accent />
        <StatCard label="Distanz gesamt" value={t.km > 0 ? `${Math.round(t.km).toLocaleString('de-DE')} km` : '–'} />
        <StatCard
          label="Pünktlich"
          value={t.onTimeShare !== null ? `${Math.round(t.onTimeShare * 100)} %` : '–'}
          sub="Abfahrt max. 2 Min. später"
        />
        <StatCard label="Ø Verspätung" value={t.avgDelay !== null ? `${t.avgDelay} Min.` : '–'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-bold text-white">Letzte Fahrten</h2>
          {rides.length === 0 ? (
            <EmptyHint>
              Noch keine Fahrten getrackt.{' '}
              <a href="#/stations" className="text-brand-soft hover:underline">
                Bahnhof öffnen
              </a>{' '}
              und die Abfahrtstafel nutzen – oder{' '}
              <a href="#/rides" className="text-brand-soft hover:underline">
                manuell eintragen
              </a>
              .
            </EmptyHint>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-edge bg-panel">
              {rides.slice(0, 6).map((ride) => (
                <div key={ride.id} className="flex items-center gap-3 border-b border-edge/40 px-4 py-3 last:border-0">
                  <LineBadge mode={ride.mode} line={ride.line} compact />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-white">
                      {ride.from.name} → {ride.to.name}
                    </p>
                    <p className="num text-[11px] text-mist">{ride.date}</p>
                  </div>
                  <span className="num shrink-0 text-xs text-mist">
                    {ride.distanceKm ? `${Math.round(ride.distanceKm)} km` : ''}
                  </span>
                </div>
              ))}
              <a
                href="#/rides"
                className="block bg-panel2/70 px-4 py-2.5 text-center text-xs font-semibold text-mist hover:text-white"
              >
                Alle Fahrten &amp; Export →
              </a>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-lg font-bold text-white">Zuletzt gesuchte Bahnhöfe</h2>
          {recents.length === 0 ? (
            <EmptyHint>Du hast noch keine Bahnhöfe geöffnet.</EmptyHint>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {recents.slice(0, 6).map((station) => (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => go(stationHref(station.id, { name: station.name, lat: station.lat, lon: station.lon }))}
                  className="flex items-center gap-3 rounded-2xl border border-edge bg-panel px-4 py-3 text-left transition hover:border-brand/50"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-brand" fill="currentColor">
                    <path d="M12 2c-4 0-8 .5-8 4v9.5c0 1.9 1.6 3.5 3.5 3.5L6 20.5l.5.5h2.2l1.2-1.3h4.2L15.3 21h2.2l.5-.5-1.5-1.5c1.9 0 3.5-1.6 3.5-3.5V6c0-3.5-4-4-8-4Zm5.5 13.5c0 .8-.7 1.5-1.5 1.5H8c-.8 0-1.5-.7-1.5-1.5V15c0-.8.7-1.5 1.5-1.5h8c.8 0 1.5.7 1.5 1.5v.5ZM9 6c0-.5.4-1 1-1h4c.6 0 1 .5 1 1s-.4 1-1 1h-4c-.6 0-1-.5-1-1Zm1.5 12.5c-.6 0-1-.4-1-1s.4-1 1-1 1 .4 1 1-.4 1-1 1Zm3 0c-.6 0-1-.4-1-1s.4-1 1-1 1 .4 1 1-.4 1-1 1Z" />
                  </svg>
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-white">{station.name}</span>
                    <span className="num block text-[11px] text-mist">{fmtDateFull(station.at)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
