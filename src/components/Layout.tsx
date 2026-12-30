import { useEffect, useState } from 'react'
import { href } from '../lib/nav'

const NAV: { to: string; label: string; match: (p: string) => boolean }[] = [
  { to: '/', label: 'Start', match: (p) => p === '/' },
  { to: '/plan', label: 'Reiseplaner', match: (p) => p.startsWith('/plan') },
  { to: '/map', label: 'Live-Karte', match: (p) => p.startsWith('/map') },
  { to: '/stations', label: 'Bahnhöfe', match: (p) => p.startsWith('/stations') || p.startsWith('/station/') },
  { to: '/rides', label: 'Meine Fahrten', match: (p) => p.startsWith('/rides') },
  { to: '/stats', label: 'Statistik', match: (p) => p.startsWith('/stats') },
]

export function getContact(): string {
  try {
    return localStorage.getItem('jp.contact') ?? ''
  } catch {
    return ''
  }
}

interface Me {
  username?: string
}

export default function Layout({
  path,
  onOpenSettings,
  children,
}: {
  path: string
  onOpenSettings: () => void
  children: React.ReactNode
}) {
  const [contact, setContact] = useState('')
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => setContact(getContact()), [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/me', { credentials: 'same-origin' })
      .then(async (res) => (res.ok ? ((await res.json()) as Me) : null))
      .then((data) => {
        if (!cancelled) setMe(data)
      })
      .catch(() => {
        if (!cancelled) setMe(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const logout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' })
    } catch {
      /* ignore */
    }
    window.location.assign('/login')
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-edge/80 bg-night/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto px-4 py-3 sm:gap-2">
          <a href={href('/')} className="mr-2 flex shrink-0 items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#fff">
                <path d="M8 3h8a3 3 0 0 1 3 3v8l3 4v2h-2l-2-3H6l-2 3H2v-2l3-4V6a3 3 0 0 1 3-3Zm0 3v4h8V6H8Zm-1 9a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Zm10 0a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z" />
              </svg>
            </span>
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-bold text-white">JourneyPlanner</span>
              <span className="block text-[10px] text-mist">Zugfahrten-Tracker Deutschland</span>
            </span>
          </a>
          <nav className="flex items-center gap-1">
            {NAV.map((item) => {
              const active = item.match(path)
              return (
                <a
                  key={item.to}
                  href={href(item.to)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-brand/15 text-white ring-1 ring-brand/50'
                      : 'text-mist hover:bg-panel2 hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              )
            })}
          </nav>
          {me?.username && (
            <span className="ml-auto flex shrink-0 items-center gap-2 rounded-lg border border-edge bg-panel px-2.5 py-1 text-xs text-mist">
              <span className="hidden sm:inline">{me.username}</span>
              <button
                type="button"
                onClick={() => void logout()}
                title="Abmelden"
                className="font-semibold text-mist hover:text-white"
              >
                Abmelden
              </button>
            </span>
          )}
          {!me && (
            <span className="ml-auto shrink-0" aria-hidden="true" />
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            title="Einstellungen"
            aria-label="Einstellungen"
            className={`shrink-0 rounded-lg p-2 text-mist hover:bg-panel2 hover:text-white ${me?.username ? '' : 'ml-auto'}`}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>

      <footer className="mt-8 border-t border-edge/60 bg-night/60 px-4 py-6 text-xs text-mist">
        <div className="mx-auto max-w-6xl space-y-2">
          <p>
            Fahrplandaten &amp; Echtzeit-Infos:{' '}
            <a className="text-sky-300 hover:underline" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">
              Transitous
            </a>{' '}
            (MOTIS-API, kostenlos nutzbar) · Karten &amp; Stationsdaten:{' '}
            <a className="text-sky-300 hover:underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap-Mitwirkende
            </a>{' '}
            ·{' '}
            <a className="text-sky-300 hover:underline" href="https://transitous.org/donate/" target="_blank" rel="noreferrer">
              Transitous unterstützen
            </a>
          </p>
          {contact && <p>Kontakt/Impressum: {contact}</p>}
          <p>
            JourneyPlanner ist Open Source (MIT). Der Norddeutschland-Katalog enthält über 1.250 Bahnstationen –
            Daten via MOTIS-API.
          </p>
        </div>
      </footer>
    </div>
  )
}
