import { useEffect, useMemo, useState } from 'react'
import { getStations, maskToModes, refreshStations, type CatalogStation } from '../lib/catalog'
import { modeInfo } from '../components/LineBadge'
import { EmptyHint, Spinner, StateChip } from '../components/Ui'
import { STATE_NAMES, STATE_ORDER, type StateCode } from '../lib/geo'
import { go, stationHref } from '../lib/nav'

const PRODUCTS = ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'SUBURBAN', 'SUBWAY']

export default function StationsView() {
  const [stations, setStations] = useState<CatalogStation[] | null>(null)
  const [source, setSource] = useState<'cache' | 'bundled'>('bundled')
  const [fetchedAt, setFetchedAt] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<'ALL' | StateCode>('ALL')
  const [updating, setUpdating] = useState(false)
  const [limit, setLimit] = useState(120)

  useEffect(() => {
    getStations().then(({ stations: list, source: src, fetchedAt: at }) => {
      setStations(list)
      setSource(src)
      setFetchedAt(at)
    })
  }, [])

  const filtered = useMemo(() => {
    if (!stations) return []
    const q = query.trim().toLowerCase()
    let out = stations
    if (stateFilter !== 'ALL') out = out.filter((s) => s.st === stateFilter)
    if (q) {
      const needle = q
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      out = out.filter((s) =>
        s.name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .includes(needle),
      )
    }
    return out
  }, [stations, query, stateFilter])

  const perState = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of stations ?? []) {
      map.set(s.st, (map.get(s.st) ?? 0) + 1)
    }
    return map
  }, [stations])

  const refresh = async () => {
    setUpdating(true)
    try {
      const fresh = await refreshStations()
      setStations(fresh)
      setSource('cache')
      setFetchedAt(new Date().toISOString())
    } finally {
      setUpdating(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Bahnhöfe in Norddeutschland</h1>
          <p className="text-sm text-mist">
            {stations === null ? (
              'Katalog wird geladen …'
            ) : (
              <>
                <strong className="text-white">{stations.length}</strong> Bahnstationen (Züge inkl. S-/U-Bahn)
                in Schleswig-Holstein, Hamburg, Bremen, Niedersachsen &amp; Mecklenburg-Vorpommern.
                {' '}Alle übrigen deutschen Bahnhöfe findest du über die Suche.
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={updating}
          className="rounded-xl border border-edge bg-panel px-3 py-2 text-xs font-semibold text-mist hover:text-white disabled:opacity-50"
          title={fetchedAt ? `API-Cache vom ${new Date(fetchedAt).toLocaleString('de-DE')}` : 'Gebündelte Datenpakets'}
        >
          {updating ? 'Aktualisiere …' : 'Katalog aus API aktualisieren'}
        </button>
      </div>
      <p className="text-[11px] text-mist/80 -mt-3">
        Quelle: {source === 'cache' ? `API-Refresh vom ${fetchedAt ? new Date(fetchedAt).toLocaleString('de-DE') : '?'}` : 'gebündeltes Datenpaket (via MOTIS map/stops generiert)'}
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(120)
          }}
          placeholder="Bahnhof filtern …"
          className="w-full rounded-2xl border border-edge bg-panel px-4 py-2.5 text-sm text-white outline-none placeholder:text-mist/60 focus:border-brand/60 sm:max-w-sm"
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setStateFilter('ALL')}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              stateFilter === 'ALL' ? 'bg-brand text-white' : 'border border-edge bg-panel text-mist hover:text-white'
            }`}
          >
            Alle ({stations?.length ?? 0})
          </button>
          {STATE_ORDER.map((code) => (
            <button
              key={code}
              type="button"
              title={STATE_NAMES[code]}
              onClick={() => setStateFilter(code)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                stateFilter === code ? 'bg-brand text-white' : 'border border-edge bg-panel text-mist hover:text-white'
              }`}
            >
              {code} ({perState.get(code) ?? 0})
            </button>
          ))}
        </div>
      </div>

      {stations === null ? (
        <Spinner label="Lade Bahnhofs-Katalog …" />
      ) : filtered.length === 0 ? (
        <EmptyHint>Keine Bahnhöfe gefunden.</EmptyHint>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-edge bg-panel">
          {filtered.slice(0, limit).map((s) => {
            const modes = maskToModes(s.m).filter((m) => PRODUCTS.includes(m))
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => go(stationHref(s.id, { name: s.name, lat: s.lat, lon: s.lon }))}
                className="flex w-full items-center gap-3 border-b border-edge/40 px-4 py-2.5 text-left transition hover:bg-panel2/70"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-white">{s.name}</p>
                  <p className="num text-[10px] text-mist/80">
                    {s.lat.toFixed(4)}° N, {s.lon.toFixed(4)}° O
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  {modes.map((m) => (
                    <span
                      key={m}
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: modeInfo(m).bg, color: modeInfo(m).fg }}
                      title={modeInfo(m).label}
                    >
                      {modeInfo(m).short}
                    </span>
                  ))}
                </div>
                <StateChip state={s.st} />
              </button>
            )
          })}
          {filtered.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + 200)}
              className="w-full bg-panel2/70 px-4 py-3 text-sm font-semibold text-mist hover:text-white"
            >
              Weitere {Math.min(200, filtered.length - limit)} anzeigen ({filtered.length - limit} übrig)
            </button>
          )}
        </div>
      )}
    </div>
  )
}
