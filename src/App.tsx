import { useEffect, useState, type ReactNode } from 'react'
import Layout from './components/Layout'
import { apiBase, setApiBase } from './api/motis'
import { href, parseHash, type RouteInfo } from './lib/nav'
import HomeView from './views/HomeView'
import PlannerView from './views/PlannerView'
import MapView from './views/MapView'
import StationsView from './views/StationsView'
import StationView from './views/StationView'
import TripView from './views/TripView'
import RidesView from './views/RidesView'
import StatsView from './views/StatsView'

function SettingsModal({ onClose }: { onClose: () => void }) {
  const [base, setBase] = useState(apiBase())
  const [contact, setContact] = useState(() => {
    try {
      return localStorage.getItem('jp.contact') ?? ''
    } catch {
      return ''
    }
  })
  const [cleared, setCleared] = useState(false)
  const [baseError, setBaseError] = useState<string | null>(null)

  const save = () => {
    setBaseError(null)
    try {
      setApiBase(base.trim())
    } catch (e) {
      setBaseError(e instanceof Error ? e.message : 'Ungültige URL')
      return
    }
    try {
      if (contact.trim()) localStorage.setItem('jp.contact', contact.trim())
      else localStorage.removeItem('jp.contact')
    } catch {
      /* ignore */
    }
    window.location.reload()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg space-y-4 rounded-3xl border border-edge bg-panel p-5" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold text-white">Einstellungen</h2>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-mist">
            API-Endpunkt (MOTIS)
          </label>
          <input
            value={base}
            onChange={(e) => setBase(e.target.value)}
            placeholder="https://api.transitous.org/api"
            className="w-full rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none focus:border-brand/60"
          />
          <p className="mt-1 text-[11px] text-mist">
            Standard: https://api.transitous.org/api (Transitous, kostenlos). Hier kannst du z. B. eine eigene
            MOTIS-Instanz eintragen (nur https:// oder localhost).
          </p>
          {baseError && (
            <p className="mt-1 rounded-lg bg-late/15 px-2.5 py-1.5 text-xs text-red-200">{baseError}</p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-mist">
            Kontakt / Impressum (wird im Footer gezeigt)
          </label>
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="z. B. https://github.com/dein-name/journeyplanner"
            className="w-full rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none focus:border-brand/60"
          />
          <p className="mt-1 text-[11px] text-mist">
            Transitous erlaubt Browser-Apps nur mit Kontaktinfo (Referer-Richtlinie).
          </p>
        </div>

        <div>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.removeItem('jp.catalog.v1')
                localStorage.removeItem('jp.recents.v1')
              } catch {
                /* ignore */
              }
              setCleared(true)
            }}
            className="rounded-xl border border-edge bg-night px-3.5 py-2 text-xs font-semibold text-mist hover:text-white"
          >
            Lokale Caches leeren (Katalog, zuletzt gesucht)
          </button>
          {cleared && <p className="mt-1 text-[11px] text-ok">Geleert.</p>}
        </div>

        <p className="text-[11px] text-mist">
          Fahrten liegen in localStorage – „Meine Fahrten → Export“ sichert sie.{' '}
          <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">
            Datenquellen &amp; Lizenzen
          </a>
        </p>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-mist hover:text-white">
            Abbrechen
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white hover:brightness-110"
          >
            Speichern (App lädt neu)
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [route, setRoute] = useState<RouteInfo>(() => parseHash())
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash())
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  let view: ReactNode = null
  const path = route.path
  if (path === '/') view = <HomeView />
  else if (path === '/plan') view = <PlannerView />
  else if (path === '/map') view = <MapView />
  else if (path === '/stations') view = <StationsView />
  else if (path === '/rides') view = <RidesView />
  else if (path === '/stats') view = <StatsView />
  else if (path.startsWith('/station/')) {
    const id = decodeURIComponent(path.slice('/station/'.length))
    view = (
      <StationView
        stopId={id}
        name={route.params.get('name') ?? undefined}
        lat={route.params.get('lat') ?? undefined}
        lon={route.params.get('lon') ?? undefined}
      />
    )
  } else if (path === '/trip') {
    view = (
      <TripView
        tripId={route.params.get('tripId') ?? ''}
        stationId={route.params.get('s') ?? undefined}
        stationName={route.params.get('sn') ?? undefined}
      />
    )
  } else {
    view = (
      <div className="rounded-3xl border border-dashed border-edge px-6 py-16 text-center">
        <p className="text-lg font-bold text-white">Seite nicht gefunden</p>
        <a href={href('/')} className="text-sm text-brand-soft hover:underline">
          Zurück zur Startseite
        </a>
      </div>
    )
  }

  const key = `${path}?${route.params.toString()}`
  return (
    <>
      <Layout path={path} onOpenSettings={() => setSettingsOpen(true)}>
        <div key={key}>{view}</div>
      </Layout>
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </>
  )
}
