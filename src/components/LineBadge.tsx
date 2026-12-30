export interface ModeInfo {
  /** langes Label für Statistiken */
  label: string
  /** Kürzel im Badge, falls keine Liniennummer vorliegt */
  short: string
  bg: string
  fg: string
}

export const MODE_INFO: Record<string, ModeInfo> = {
  HIGHSPEED_RAIL: { label: 'ICE (Hochgeschwindigkeit)', short: 'ICE', bg: '#ec0016', fg: '#ffffff' },
  LONG_DISTANCE: { label: 'IC/EC', short: 'IC', bg: '#9f1239', fg: '#ffffff' },
  NIGHT_RAIL: { label: 'Nachtzug', short: 'NJ', bg: '#4338ca', fg: '#ffffff' },
  REGIONAL_RAIL: { label: 'Regionalzug (RE/RB)', short: 'RE', bg: '#1d4ed8', fg: '#ffffff' },
  SUBURBAN: { label: 'S-Bahn', short: 'S', bg: '#047857', fg: '#ffffff' },
  SUBWAY: { label: 'U-Bahn', short: 'U', bg: '#1e3a8a', fg: '#ffffff' },
  TRAM: { label: 'Tram', short: 'TRAM', bg: '#b45309', fg: '#ffffff' },
  BUS: { label: 'Bus', short: 'BUS', bg: '#475569', fg: '#ffffff' },
  FERRY: { label: 'Fähre', short: 'FÄHRE', bg: '#0e7490', fg: '#ffffff' },
  COACH: { label: 'Fernbus', short: 'BUS', bg: '#525252', fg: '#ffffff' },
  WALK: { label: 'Fußweg', short: 'FUSS', bg: '#374151', fg: '#d1d5db' },
  OTHER: { label: 'Sonstige', short: '—', bg: '#4b5563', fg: '#ffffff' },
}

export const modeInfo = (mode: string): ModeInfo =>
  MODE_INFO[mode] ?? { label: mode, short: mode.slice(0, 5), bg: '#4b5563', fg: '#ffffff' }

/** Schöne Anzeige für ein Produkt in Listen. */
export function productLabel(mode: string): string {
  return MODE_INFO[mode]?.label ?? mode
}

interface BadgeProps {
  mode: string
  line?: string
  cancelled?: boolean
  compact?: boolean
}

export default function LineBadge({ mode, line, cancelled, compact }: BadgeProps) {
  const info = modeInfo(mode)
  const text = (line ?? '').trim() || info.short
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-md font-bold tracking-wide ${
        compact ? 'min-w-9 px-1.5 py-0.5 text-[11px]' : 'min-w-12 px-2 py-1 text-xs'
      } ${cancelled ? 'opacity-40 line-through' : ''}`}
      style={{ backgroundColor: info.bg, color: info.fg }}
      title={info.label + (line ? ` – ${line}` : '')}
    >
      {text}
    </span>
  )
}
