import { useEffect, useMemo, useRef, useState } from 'react'
import { geocode } from '../api/motis'
import { getStations, searchStations, type CatalogStation } from '../lib/catalog'
import { stateOf } from '../lib/geo'

export interface StationPick {
  id?: string
  name: string
  lat?: number
  lon?: number
  state?: string | null
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

async function loadCatalogOnce(): Promise<CatalogStation[]> {
  // kleine Verzögerung, damit die erste App-Paint-Phase nicht blockiert
  const { stations } = await getStations()
  return stations
}

let catalogCache: Promise<CatalogStation[]> | null = null
const catalog = (): Promise<CatalogStation[]> =>
  (catalogCache ??= loadCatalogOnce())

interface Row {
  pick: StationPick
  source: 'Katalog' | 'API'
  scoreVal: number
}

export default function StopSearch({
  onSelect,
  placeholder = 'Bahnhof suchen …',
  autoFocus = false,
  bias,
}: {
  onSelect: (pick: StationPick) => void
  placeholder?: string
  autoFocus?: boolean
  /** "lat,lon" Bevorzugung der Region */
  bias?: string
}) {
  const [query, setQuery] = useState('')
  const [apiRows, setApiRows] = useState<Row[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [loadingApi, setLoadingApi] = useState(false)
  const [catalogList, setCatalogList] = useState<CatalogStation[]>([])
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    catalog().then((list) => {
      if (!cancelled) setCatalogList(list)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Geocode (API) mit Debounce
  useEffect(() => {
    const q = query.trim()
    if (q.length < 3) {
      setApiRows([])
      return
    }
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      setLoadingApi(true)
      try {
        const matches = await geocode(q, { num: 8, placeBias: bias, signal: ctrl.signal })
        setApiRows(
          matches.map((m) => ({
            pick: { id: m.id, name: m.name, lat: m.lat, lon: m.lon },
            source: 'API',
            scoreVal: 0,
          })),
        )
      } catch {
        setApiRows([])
      } finally {
        setLoadingApi(false)
      }
    }, 350)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [query, bias])

  const rows: Row[] = useMemo(() => {
    const q = query.trim()
    if (q.length < 2) return []
    const out: Row[] = []
    const seen = new Set<string>()
    for (const s of searchStations(catalogList, q, 8)) {
      out.push({ pick: { ...s }, source: 'Katalog', scoreVal: 1 })
      seen.add(`${fold(s.name)}|${s.id}`)
    }
    for (const r of apiRows) {
      const key = `${fold(r.pick.name ?? '')}|${r.pick.id ?? ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(r)
    }
    return out.slice(0, 14)
  }, [query, catalogList, apiRows])

  useEffect(() => {
    setActive(0)
  }, [rows.length, query])

  // Klick außerhalb schließt
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const choose = (row: Row) => {
    const state = row.pick.lat !== undefined && row.pick.lon !== undefined
      ? stateOf(row.pick.lat, row.pick.lon) ?? null
      : null
    onSelect({ ...row.pick, state })
    setQuery('')
    setApiRows([])
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (rows.length) setOpen(true)
      setActive((a) => Math.min(a + 1, rows.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && rows[active]) {
        e.preventDefault()
        choose(rows[active])
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <div className="flex items-center gap-2 rounded-2xl border border-edge bg-panel px-4 py-3 focus-within:border-brand/60">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-mist" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          autoFocus={autoFocus}
          placeholder={placeholder}
          className="w-full bg-transparent text-base text-white outline-none placeholder:text-mist/70"
          role="combobox"
          aria-expanded={open}
        />
        {loadingApi && (
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-edge border-t-brand" />
        )}
      </div>

      {open && query.trim().length >= 2 && (
        <div className="scrollbar-thin absolute z-40 mt-2 max-h-80 w-full overflow-y-auto rounded-2xl border border-edge bg-panel2 shadow-2xl">
          {rows.length === 0 && (
            <p className="px-4 py-4 text-sm text-mist">
              {loadingApi ? 'Suche läuft …' : 'Kein Bahnhof gefunden.'}
            </p>
          )}
          {rows.map((row, i) => {
            const state =
              row.pick.lat !== undefined && row.pick.lon !== undefined
                ? stateOf(row.pick.lat, row.pick.lon)
                : undefined
            return (
              <button
                key={`${row.pick.id ?? row.pick.name}`}
                type="button"
                onClick={() => choose(row)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left ${
                  i === active ? 'bg-edge/60' : ''
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm text-white">{row.pick.name}</span>
                  {state && <span className="text-[11px] text-mist">{state}</span>}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                    row.source === 'Katalog' ? 'bg-brand/20 text-brand-soft' : 'bg-edge/70 text-mist'
                  }`}
                >
                  {row.source === 'Katalog' ? 'NORDEN' : 'API'}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
