/* Kartenkachel-Anbieter – ausschließlich kostenlose Dienste OHNE API-Key.
 * (CARTO wurde entfernt: „free basemaps“ verlangen inzwischen einen API-Key
 * und liefern sonst Fehlerkacheln.) */

export interface TileProvider {
  id: string
  label: string
  url: string
  attribution: string
  maxNativeZoom: number
}

export const TILE_PROVIDERS: TileProvider[] = [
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

export const DEFAULT_TILE_PROVIDER = 'opnv'

export function getTileProviderId(): string {
  try {
    return localStorage.getItem('jp.tiles') === 'osm' ? 'osm' : DEFAULT_TILE_PROVIDER
  } catch {
    return DEFAULT_TILE_PROVIDER
  }
}

export function setTileProviderId(id: string): void {
  try {
    localStorage.setItem('jp.tiles', id)
  } catch {
    /* ignore */
  }
}

export function tileProviderById(id: string): TileProvider {
  return TILE_PROVIDERS.find((p) => p.id === id) ?? TILE_PROVIDERS[0]
}
