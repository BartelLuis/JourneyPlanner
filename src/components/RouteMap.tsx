import { useEffect, useRef, useState } from 'react'
import type { LayerGroup, Map as LeafletMap, Polyline } from 'leaflet'
import { getTileProviderId, tileProviderById } from '../lib/tiles'

interface RouteMapProps {
  /** Streckenpunkte [lat, lon] */
  points: [number, number][]
  /** Einstieg-Marker (Index in points; außerhalb des Bereichs = kein Marker) */
  fromIdx: number
  /** Ausstieg-Marker (Index in points) */
  toIdx: number
  lineColor?: string
}

/**
 * Echte Leaflet-Karte mit Routenverlauf (keyless Kacheln wie in der Live-Karte).
 * Die Karte wird bei Änderung der Punkte neu initialisiert; Einstieg/Ausstieg-
 * Marker werden ohne Neuaufbau aktualisiert.
 */
export default function RouteMap({ points, fromIdx, toIdx, lineColor = '#ec0016' }: RouteMapProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const lineRef = useRef<Polyline | null>(null)
  const markerLayerRef = useRef<LayerGroup | null>(null)
  const leafletRef = useRef<typeof import('leaflet') | null>(null)
  const [epoch, setEpoch] = useState(0)

  // Karte einmalig pro Punkte-Satz aufbauen
  useEffect(() => {
    if (points.length < 2) return
    let cancelled = false
    import('leaflet').then((Lmod) => {
      const L = Lmod.default ?? Lmod
      if (cancelled || !hostRef.current) return
      leafletRef.current = L
      const map = L.map(hostRef.current, {
        zoomControl: false,
        scrollWheelZoom: false,
        attributionControl: true,
      })
      const provider = tileProviderById(getTileProviderId())
      L.tileLayer(provider.url, {
        maxZoom: 17,
        maxNativeZoom: provider.maxNativeZoom,
        attribution: provider.attribution,
      }).addTo(map)
      const line = L.polyline(points, { color: lineColor, weight: 4, opacity: 0.9 }).addTo(map)
      markerLayerRef.current = L.layerGroup().addTo(map)
      map.fitBounds(line.getBounds().pad(0.15))
      mapRef.current = map
      lineRef.current = line
      setEpoch((e) => e + 1)
    })
    return () => {
      cancelled = true
      mapRef.current?.remove()
      mapRef.current = null
      lineRef.current = null
      markerLayerRef.current = null
    }
  }, [points, lineColor])

  // Nur die Einstieg-/Ausstieg-Marker austauschen
  useEffect(() => {
    const L = leafletRef.current
    const layer = markerLayerRef.current
    if (epoch === 0 || !L || !layer || points.length < 2) return
    layer.clearLayers()
    const marker = (idx: number, fill: string, radius: number) => {
      if (idx < 0 || idx >= points.length) return
      L.circleMarker(points[idx], {
        radius,
        color: '#ffffff',
        weight: 2,
        fillColor: fill,
        fillOpacity: 1,
      }).addTo(layer)
    }
    marker(fromIdx, '#ffffff', 6)
    marker(toIdx, '#22c55e', 7)
  }, [epoch, points, fromIdx, toIdx])

  return (
    <div
      className="h-64 w-full overflow-hidden rounded-2xl border border-edge bg-night sm:h-72"
      ref={hostRef}
    />
  )
}
