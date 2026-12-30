import { useCallback, useEffect, useRef, useState } from 'react'
import type { LayerGroup, Map as LeafletMap, TileLayer } from 'leaflet'
import { mapTrips } from '../api/motis'
import type { TripSegment } from '../api/types'
import { decodePolyline } from '../lib/geo'
import { modeInfo } from '../components/LineBadge'

const RAIL_MODES = new Set([
  'HIGHSPEED_RAIL',
  'LONG_DISTANCE',
  'NIGHT_RAIL',
  'REGIONAL_RAIL',
  'SUBURBAN',
  'SUBWAY',
])

/** Schutz gegen HTML-Injection in Leaflet-Popups (Namen kommen aus der API). */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )
}

/* Kartenkachel-Anbieter – ausschließlich kostenlose Dienste OHNE API-Key.
 * CARTO wurde entfernt: deren „free basemaps" verlangen inzwischen einen
 * API-Key und liefern sonst Fehlerkacheln („API KEY REQUIRED"). */
interface TileProvider {
  id: string
  label: string
  url: string
  attribution: string
  maxNativeZoom: number
}

const TILE_PROVIDERS: TileProvider[] = [
  {
    id: 'opnv',
    label: 'ÖPNV-Karte',
    url: 'https://tileserver.memomaps.de/tilegen/{z}/{x}/{y}.png',
    attribution:
      'Fahrten: <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a> · ' +
      'Karte: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">&copy; OpenStreetMap-Mitwirkende</a> · ' +
      'Kacheln: <a href="https://memomaps.de/" target="_blank" rel="noreferrer">ÖPNVKarte (AGPL)</a> – zeigt Bahn-/ÖPNV-Linien',
    maxNativeZoom: 18,
  },
  {
    id: 'osm',
    label: 'OSM (hell)',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      'Fahrten: <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a> · ' +
      'Karte: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">&copy; OpenStreetMap-Mitwirkende</a>',
    maxNativeZoom: 19,
  },
]

const DEFAULT_TILE_PROVIDER = 'opnv'

interface SegRT {
  pts: [number, number][]
  dep: number
  arr: number
  delayedDep: number | null
}

interface TripRT {
  tripId: string
  displayName: string
  line: string
  mode: string
  fromName: string
  toName: string
  delayMin: number | null
  segs: SegRT[]
  lastPos: [number, number]
}

function positionAt(trip: TripRT, now: number): [number, number] {
  for (const seg of trip.segs) {
    if (now < seg.dep) return trip.lastPos
    if (now >= seg.dep && now <= seg.arr) {
      const total = seg.pts.length
      if (total < 2) return seg.pts[0] ?? trip.lastPos
      const f = Math.max(0, Math.min(1, (now - seg.dep) / Math.max(seg.arr - seg.dep, 1)))
      // Distanz-gewichtete Interpolation entlang der Polyline
      const segLens: number[] = []
      let sum = 0
      for (let i = 1; i < total; i++) {
        const d = Math.hypot(
          (seg.pts[i][0] - seg.pts[i - 1][0]) * 111.32,
          (seg.pts[i][1] - seg.pts[i - 1][1]) * 111.32 * Math.cos((seg.pts[i][0] * Math.PI) / 180),
        )
        segLens.push(d)
        sum += d
      }
      let target = f * sum
      for (let i = 0; i < segLens.length; i++) {
        if (target <= segLens[i] || i === segLens.length - 1) {
          const t = segLens[i] === 0 ? 0 : Math.min(1, target / segLens[i])
          const a = seg.pts[i]
          const b = seg.pts[i + 1]
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
        }
        target -= segLens[i]
      }
    }
  }
  return trip.segs.length ? (trip.segs[trip.segs.length - 1].pts.at(-1) ?? trip.lastPos) : trip.lastPos
}

export default function MapView() {
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const tripsLayerRef = useRef<LayerGroup | null>(null)
  const tileLayerRef = useRef<TileLayer | null>(null)
  const railOnlyRef = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [railOnly, setRailOnly] = useState(true)
  const [auto, setAuto] = useState(true)
  const [count, setCount] = useState<number | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const [hint, setHint] = useState<string>('')
  const [apiError, setApiError] = useState<string | null>(null)
  const [tileErrors, setTileErrors] = useState(0)
  const [providerId, setProviderId] = useState<string>(() => {
    try {
      return localStorage.getItem('jp.tiles') === 'osm' ? 'osm' : DEFAULT_TILE_PROVIDER
    } catch {
      return DEFAULT_TILE_PROVIDER
    }
  })

  useEffect(() => {
    railOnlyRef.current = railOnly
  }, [railOnly])

  const fetchData = useCallback(async () => {
    const map = mapRef.current
    if (!map) return
    const zoom = map.getZoom()
    if (zoom < 6) {
      setHint('Zoome näher heran, um Fahrten zu laden.')
      return
    }
    setHint(zoom < 9 ? 'Bei kleiner Zoomstufe zeigt MOTIS nur Fernverkehr – zoome für S-/Regionalverkehr.' : '')
    const b = map.getBounds()
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const now = Date.now()
    try {
      const segments = await mapTrips(
        {
          minLat: b.getSouth(),
          minLon: b.getWest(),
          maxLat: b.getNorth(),
          maxLon: b.getEast(),
          zoom,
          startTime: new Date(now - 8 * 60000).toISOString(),
          endTime: new Date(now + 25 * 60000).toISOString(),
          signal: ctrl.signal,
        },
      )
      if (ctrl.signal.aborted) return
      drawTrips(segments)
      setUpdatedAt(new Date().toLocaleTimeString('de-DE'))
      setApiError(null)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setApiError(
          e instanceof Error
            ? `${e.message} (Transitous ist kostenlos und braucht keinen API-Key – prüfe ggf. Einstellungen)`
            : 'Fahrplandaten konnten nicht geladen werden.',
        )
      }
      /* Abbruch (neuer Kartenausschnitt) bleibt lautlos */
    }
  }, [])

  const drawTrips = useCallback((rawSegments: TripSegment[]) => {
    const L = (window as unknown as { __leaflet?: typeof import('leaflet') }).__leaflet
    const map = mapRef.current
    const layer = tripsLayerRef.current
    if (!L || !map || !layer) return
    layer.clearLayers()

    const filtered = railOnlyRef.current
      ? rawSegments.filter((s) => RAIL_MODES.has(s.mode))
      : rawSegments

    const byTrip = new Map<string, TripRT>()
    for (const seg of filtered) {
      const info = seg.trips?.[0]
      if (!info?.tripId) continue
      const depMs = seg.scheduledDeparture ? new Date(seg.scheduledDeparture).getTime() : null
      const depActualMs = seg.departure ? new Date(seg.departure).getTime() : null
      const arrMs = seg.scheduledArrival ? new Date(seg.scheduledArrival).getTime() : null
      if (depMs === null || arrMs === null) continue
      const pts = decodePolyline(seg.polyline, 5).map(([lat, lon]) => [lat, lon] as [number, number])
      const delayMin =
        depActualMs !== null && depMs !== null
          ? Math.round((depActualMs - depMs) / 60000)
          : null
      let trip = byTrip.get(info.tripId)
      if (!trip) {
        trip = {
          tripId: info.tripId,
          displayName: info.displayName ?? '',
          line: info.displayName ?? '',
          mode: seg.mode,
          fromName: seg.from?.name ?? '',
          toName: seg.to?.name ?? '',
          delayMin,
          segs: [],
          lastPos: pts[0] ?? [53.55, 10],
        }
        byTrip.set(info.tripId, trip)
      }
      trip.segs.push({ pts, dep: depMs, arr: arrMs, delayedDep: depActualMs })
      if (trip.fromName === '' && seg.from?.name) trip.fromName = seg.from.name
    }

    const list = [...byTrip.values()]
    list.sort((a, b) => b.delayMin ?? 0 - (a.delayMin ?? 0))
    setCount(list.length)

    const now = Date.now()
    for (const trip of list) {
      const info = modeInfo(trip.mode)
      const coordinated = trip.segs.flatMap((s) => s.pts)
      if (coordinated.length > 1) {
        L.polyline(coordinated, { color: info.bg, weight: 2.5, opacity: 0.55 }).addTo(layer)
      }
      const pos = positionAt(trip, now)
      const delayText = trip.delayMin === null ? '' : trip.delayMin > 0 ? ` · +${trip.delayMin} Min.` : ' · pünktlich'
      const marker = L.circleMarker(pos, {
        radius: 6,
        color: '#ffffff',
        weight: 1.5,
        fillColor: info.bg,
        fillOpacity: 1,
        className: 'train-dot',
      })
      const safe = {
        line: escapeHtml(trip.displayName || info.short),
        from: escapeHtml(trip.fromName),
        to: escapeHtml(trip.toName),
        label: escapeHtml(info.label),
      }
      marker.bindPopup(
        `<div style="min-width:180px">
          <strong style="display:inline-block;padding:2px 8px;border-radius:6px;background:${info.bg};color:${info.fg};font-size:12px">${safe.line}</strong>
          <p style="margin:6px 0 2px;font-weight:600">${safe.from} → ${safe.to}</p>
          <p style="margin:0;font-size:12px;color:#93a0bd">${safe.label}${delayText}</p>
          <a href="#/trip?tripId=${encodeURIComponent(trip.tripId)}" style="display:inline-block;margin-top:6px;font-size:12px;color:#7dd3fc">Zuglauf &amp; tracken →</a>
        </div>`,
      )
      marker.bindTooltip(trip.displayName || info.short, { direction: 'top' })
      marker.addTo(layer)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    import('leaflet').then((Lmod) => {
      const L = Lmod.default ?? Lmod
      ;(window as unknown as { __leaflet?: typeof import('leaflet') }).__leaflet = L
      if (cancelled || !hostRef.current) return
      const map = L.map(hostRef.current, {
        center: [53.9, 10.4],
        zoom: 8,
        minZoom: 5,
        maxZoom: 17,
      })
      mapRef.current = map
      tripsLayerRef.current = L.layerGroup().addTo(map)
      // Kachel-Fehler sichtbar machen (z. B. Anbieter vorübergehend down)
      map.on('tileerror', () => setTileErrors((n) => n + 1))
      setLoaded(true)

      let timer: ReturnType<typeof setTimeout> | null = null
      const schedule = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void fetchData(), 600)
      }
      map.on('moveend', schedule)
      map.on('zoomend', schedule)
      void fetchData()
    })
    return () => {
      cancelled = true
      abortRef.current?.abort()
      mapRef.current?.remove()
      mapRef.current = null
    }
  }, [fetchData])

  // Kachel-Layer je nach gewähltem Anbieter (neu) aufbauen
  useEffect(() => {
    if (!loaded) return
    const L = (window as unknown as { __leaflet?: typeof import('leaflet') }).__leaflet
    const map = mapRef.current
    if (!L || !map) return
    tileLayerRef.current?.remove()
    const provider = TILE_PROVIDERS.find((p) => p.id === providerId) ?? TILE_PROVIDERS[0]
    tileLayerRef.current = L.tileLayer(provider.url, {
      maxZoom: 19,
      maxNativeZoom: provider.maxNativeZoom,
      attribution: provider.attribution,
    }).addTo(map)
    setTileErrors(0)
  }, [providerId, loaded])

  useEffect(() => {
    if (loaded) void fetchData()
  }, [railOnly, loaded, fetchData])

  useEffect(() => {
    if (!auto || !loaded) return
    const interval = setInterval(() => void fetchData(), 30000)
    return () => clearInterval(interval)
  }, [auto, loaded, fetchData])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Live-Karte</h1>
          <p className="text-sm text-mist">
            Züge in Echtzeit im gewählten Kartenausschnitt {count !== null &&<>– <strong className="text-white">{count}</strong> Fahrten
            {updatedAt && <> · Stand <span className="num">{updatedAt}</span></>}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-xl border border-edge bg-panel p-1" role="group" aria-label="Kartenstil">
            {TILE_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                title={`Kartenstil: ${p.label} (kostenlos, ohne API-Key)`}
                onClick={() => {
                  setProviderId(p.id)
                  try {
                    localStorage.setItem('jp.tiles', p.id)
                  } catch {
                    /* ignore */
                  }
                }}
                className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                  providerId === p.id ? 'bg-brand text-white' : 'text-mist hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setRailOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              railOnly ? 'border-brand/60 bg-brand/15 text-white' : 'border-edge bg-panel text-mist hover:text-white'
            }`}
          >
            {railOnly ? 'Nur Züge' : 'Alle Verkehrsmittel'}
          </button>
          <button
            type="button"
            onClick={() => setAuto((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              auto ? 'border-ok/50 bg-ok/15 text-white' : 'border-edge bg-panel text-mist hover:text-white'
            }`}
          >
            {auto ? 'Auto-Update (30 s)' : 'Pausiert'}
          </button>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="rounded-xl border border-edge bg-panel px-3 py-1.5 text-xs font-semibold text-mist hover:text-white"
          >
            Jetzt aktualisieren
          </button>
        </div>
      </div>
      {hint && <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-amber-200">{hint}</p>}
      {apiError && (
        <p className="rounded-xl border border-late/40 bg-late/10 px-3 py-2 text-xs text-red-200">{apiError}</p>
      )}
      {tileErrors >= 6 && !apiError && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-amber-200">
          {tileErrors} Kartenkacheln konnten nicht geladen werden. Falls die Karte leer bleibt, wechsle oben den
          Kartenstil – alle eingebauten Stile sind kostenlos und benötigen keinen API-Key.
        </p>
      )}
      <div className="h-[70vh] overflow-hidden rounded-3xl border border-edge" ref={hostRef} />
      <p className="text-[11px] text-mist">
        Farblegende: <span style={{ color: modeInfo('HIGHSPEED_RAIL').bg }}>■</span> ICE ·{' '}
        <span style={{ color: modeInfo('LONG_DISTANCE').bg }}>■</span> IC/EC ·{' '}
        <span style={{ color: modeInfo('NIGHT_RAIL').bg }}>■</span> Nachtzug ·{' '}
        <span style={{ color: modeInfo('REGIONAL_RAIL').bg }}>■</span> RE/RB ·{' '}
        <span style={{ color: modeInfo('SUBURBAN').bg }}>■</span> S-Bahn ·{' '}
        <span style={{ color: modeInfo('SUBWAY').bg }}>■</span> U-Bahn – Positionen werden aus Verspätungsdaten
        interpoliert (kein GPS der Züge).
      </p>
    </div>
  )
}
