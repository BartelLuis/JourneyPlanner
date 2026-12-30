const TZ = 'Europe/Berlin'

const timeFmt = new Intl.DateTimeFormat('de-DE', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TZ,
})
const dateFmt = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  timeZone: TZ,
})
const dateFullFmt = new Intl.DateTimeFormat('de-DE', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: TZ,
})
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: TZ,
})
const monthKeyFmt = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  timeZone: TZ,
})

export const fmtTime = (iso?: string | null): string =>
  iso ? timeFmt.format(new Date(iso)) : '--:--'

export const fmtDate = (iso: string): string => dateFmt.format(new Date(iso))

export const fmtDateFull = (iso: string): string => dateFullFmt.format(new Date(iso))

/** YYYY-MM-DD in Europe/Berlin */
export const dayKey = (iso: string): string => dayKeyFmt.format(new Date(iso))

/** YYYY-MM in Europe/Berlin */
export const monthKey = (iso: string): string => monthKeyFmt.format(new Date(iso))

/** Verspätung in Minuten (actual - planned); null wenn unbekannt. */
export function delayMinutes(
  planned?: string | null,
  actual?: string | null,
): number | null {
  if (!planned || !actual) return null
  const ms = new Date(actual).getTime() - new Date(planned).getTime()
  if (Number.isNaN(ms)) return null
  return Math.round(ms / 60000)
}

export function fmtDelay(min: number | null): string {
  if (min === null) return ''
  if (min === 0) return 'pünktlich'
  if (min > 0) return `+${min} Min.`
  return `${min} Min.`
}

export function fmtKm(km: number): string {
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(
    Math.round(km * 10) / 10,
  )} km`
}

export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  if (h === 0) return `${m} Min.`
  return `${h}:${String(m).padStart(2, '0')} h`
}

export const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mär',
  'Apr',
  'Mai',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dez',
]
