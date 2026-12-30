import type { ReactNode } from 'react'

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 px-2 py-8 text-sm text-mist">
      <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-edge border-t-brand" />
      {label ?? 'Lade …'}
    </div>
  )
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : 'Unbekannter Fehler'
  return (
    <div className="rounded-xl border border-late/40 bg-late/10 px-4 py-3 text-sm text-red-200">
      <p className="font-semibold">Fehler</p>
      <p className="mt-1 text-red-100/80">{msg}</p>
      {retry && (
        <button
          type="button"
          onClick={retry}
          className="mt-2 rounded-lg bg-late/20 px-3 py-1.5 text-xs font-semibold text-white hover:bg-late/30"
        >
          Erneut versuchen
        </button>
      )}
    </div>
  )
}

export function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  accent?: boolean
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        accent ? 'border-brand/40 bg-brand/10' : 'border-edge bg-panel'
      }`}
    >
      <p className="text-xs font-medium uppercase tracking-wider text-mist">{label}</p>
      <p className="num mt-1 text-2xl font-bold text-white">{value}</p>
      {sub && <p className="mt-1 text-xs text-mist">{sub}</p>}
    </div>
  )
}

export function StateChip({ state }: { state: string }) {
  return (
    <span className="rounded bg-edge/70 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-mist">
      {state}
    </span>
  )
}

export function EmptyHint({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-edge px-4 py-10 text-center text-sm text-mist">
      {children}
    </div>
  )
}
