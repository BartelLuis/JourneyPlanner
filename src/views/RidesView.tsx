import { useRef, useState } from 'react'
import LineBadge from '../components/LineBadge'
import { EmptyHint, StatCard, StateChip } from '../components/Ui'
import { delayMinutes, fmtDateFull, fmtDelay, fmtKm, fmtTime, monthKey } from '../lib/format'
import { haversineKm } from '../lib/geo'
import { go } from '../lib/nav'
import type { Ride } from '../lib/storage'
import { useRides } from '../lib/useRides'
import StopSearch, { type StationPick } from '../components/StopSearch'

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]

function monthLabel(key: string): string {
  const [y, m] = key.split('-')
  return `${MONTH_NAMES[Number(m) - 1]} ${y}`
}

function localInputValue(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function ManualRideDialog({
  onClose,
  onSave,
}: {
  onClose: () => void
  onSave: (ride: Ride) => Promise<void>
}) {
  const [from, setFrom] = useState<StationPick | null>(null)
  const [to, setTo] = useState<StationPick | null>(null)
  const [line, setLine] = useState('')
  const [mode, setMode] = useState('REGIONAL_RAIL')
  const [when, setWhen] = useState(localInputValue())
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    if (!from || !to) return
    let km: number | undefined
    if (
      from.lat !== undefined &&
      from.lon !== undefined &&
      to.lat !== undefined &&
      to.lon !== undefined
    ) {
      km = Math.round(haversineKm(from.lat, from.lon, to.lat, to.lon) * 10) / 10
    }
    const ride: Ride = {
      id: crypto.randomUUID(),
      savedAt: new Date().toISOString(),
      date: new Date(when).toISOString(),
      line: line.trim() || '—',
      mode,
      from: { name: from.name, lat: from.lat, lon: from.lon },
      to: { name: to.name, lat: to.lat, lon: to.lon },
      distanceKm: km,
      approximate: true,
      note: note.trim() || undefined,
    }
    setSaving(true)
    setError(null)
    try {
      await onSave(ride)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Speichern fehlgeschlagen')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg space-y-3 rounded-3xl border border-edge bg-panel p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold text-white">Fahrt manuell eintragen</h2>
        <p className="text-xs text-mist">Für vergangene Fahrten ohne Live-Daten. Distanz als Luftlinie.</p>
        <div className="space-y-2">
          {from ? (
            <button
              type="button"
              onClick={() => setFrom(null)}
              className="w-full rounded-2xl border border-brand/50 bg-brand/10 px-4 py-2.5 text-left text-sm text-white"
            >
              Von: {from.name} (ändern)
            </button>
          ) : (
            <StopSearch onSelect={setFrom} placeholder="Startbahnhof …" />
          )}
          {to ? (
            <button
              type="button"
              onClick={() => setTo(null)}
              className="w-full rounded-2xl border border-brand/50 bg-brand/10 px-4 py-2.5 text-left text-sm text-white"
            >
              Nach: {to.name} (ändern)
            </button>
          ) : (
            <StopSearch onSelect={setTo} placeholder="Zielbahnhof …" />
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            value={line}
            onChange={(e) => setLine(e.target.value)}
            placeholder="Linie (z. B. RE70, ICE 588)"
            className="rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none placeholder:text-mist/60 focus:border-brand/60"
          />
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none focus:border-brand/60"
          >
            <option value="HIGHSPEED_RAIL">ICE</option>
            <option value="LONG_DISTANCE">IC/EC</option>
            <option value="NIGHT_RAIL">Nachtzug</option>
            <option value="REGIONAL_RAIL">RE/RB</option>
            <option value="SUBURBAN">S-Bahn</option>
            <option value="SUBWAY">U-Bahn</option>
            <option value="TRAM">Tram</option>
            <option value="BUS">Bus</option>
            <option value="FERRY">Fähre</option>
          </select>
          <input
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className="num col-span-2 rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none focus:border-brand/60"
          />
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Notiz (optional)"
          className="w-full rounded-2xl border border-edge bg-night px-4 py-2.5 text-sm text-white outline-none placeholder:text-mist/60 focus:border-brand/60"
        />
        {error && <p className="rounded-lg bg-late/15 px-3 py-2 text-xs text-red-200">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-mist hover:text-white"
          >
            Abbrechen
          </button>
          <button
            type="button"
            disabled={!from || !to || saving}
            onClick={() => void save()}
            className="rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-40"
          >
            {saving ? 'Speichern …' : 'Speichern'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function RidesView() {
  const { rides, error, busy, add, update, remove, replaceAll } = useRides()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingNote, setEditingNote] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const list = rides ?? []
  const monthKm = list.reduce((s, r) => s + (r.distanceKm ?? 0), 0)
  const delays = list
    .map((r) => delayMinutes(r.plannedDep, r.actualDep))
    .filter((d): d is number => d !== null)
  const avgDelay = delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null
  const onTime = delays.filter((d) => d <= 2).length
  const onTimeShare = delays.length ? onTime / delays.length : null

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `fahrtendaten-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const importJson = (file: File) => {
    file
      .text()
      .then(async (text) => {
        const data = JSON.parse(text)
        if (!Array.isArray(data)) throw new Error('Keine Liste')
        if (
          !window.confirm(
            `${data.length} Fahrten importieren und die bestehende Liste (${list.length} Einträge) ersetzen?`,
          )
        ) {
          return
        }
        await replaceAll(data as Ride[])
      })
      .catch((e) => window.alert(`Import fehlgeschlagen: ${e.message}`))
  }

  const groups: { key: string; rides: Ride[] }[] = []
  for (const ride of list) {
    const key = monthKey(ride.date)
    const last = groups[groups.length - 1]
    if (last?.key === key) last.rides.push(ride)
    else groups.push({ key, rides: [ride] })
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Meine Fahrten</h1>
          <p className="text-sm text-mist">
            {rides === null ? 'Lade Fahrten …' : `${list.length} getrackte Fahrten`} · serverseitig pro Nutzer gespeichert
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            className="rounded-xl bg-brand px-3.5 py-2 text-xs font-bold text-white hover:brightness-110"
          >
            + Manuelle Fahrt
          </button>
          <button
            type="button"
            onClick={exportJson}
            disabled={list.length === 0}
            className="rounded-xl border border-edge bg-panel px-3.5 py-2 text-xs font-semibold text-mist hover:text-white disabled:opacity-40"
          >
            Export (JSON)
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={rides === null}
            className="rounded-xl border border-edge bg-panel px-3.5 py-2 text-xs font-semibold text-mist hover:text-white disabled:opacity-40"
          >
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importJson(f)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Fahrten" value={rides === null ? '…' : list.length} accent />
        <StatCard label="Kilometer" value={list.length ? fmtKm(monthKm) : '–'} />
        <StatCard label="Ø Verspätung" value={avgDelay !== null ? `${avgDelay} Min.` : '–'} />
        <StatCard
          label="Pünktlich"
          value={onTimeShare !== null ? `${Math.round(onTimeShare * 100)} %` : '–'}
          sub="≤ 2 Min. bei Abfahrt"
        />
      </div>

      {error !== null && (
        <div className="rounded-2xl border border-late/40 bg-late/10 px-4 py-3 text-sm text-red-200">
          Fahrten konnten nicht geladen werden ({error instanceof Error ? error.message : 'Fehler'}).
          Bist du{' '}
          <a href="/login" className="underline">
            angemeldet
          </a>
          ?
        </div>
      )}

      {rides === null && error === null && (
        <div className="rounded-2xl border border-edge bg-panel px-4 py-8 text-center text-sm text-mist">
          Lade Fahrten …
        </div>
      )}

      {rides !== null && list.length === 0 && (
        <EmptyHint>
          Noch nichts getrackt. Suche einen Bahnhof, öffne die Abfahrtstafel, wähle deinen Zug und klicke
          auf „Fahrt merken“.
        </EmptyHint>
      )}

      {list.length > 0 && (
        <div className="space-y-5">
          {groups.map((group) => (
            <div key={group.key}>
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-mist">
                {monthLabel(group.key)} · {fmtKm(group.rides.reduce((s, r) => s + (r.distanceKm ?? 0), 0))}
              </h2>
              <div className="overflow-hidden rounded-2xl border border-edge bg-panel">
                {group.rides.map((ride) => {
                  const delay = delayMinutes(ride.plannedDep, ride.actualDep)
                  const arrDelay = delayMinutes(ride.plannedArr, ride.actualArr)
                  return (
                    <div key={ride.id} className="border-b border-edge/40 px-4 py-3 last:border-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="num w-28 shrink-0 text-xs text-mist">{fmtDateFull(ride.date)}</span>
                        <LineBadge mode={ride.mode} line={ride.line} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-white">
                            {ride.from.name} → {ride.to.name}
                          </p>
                          <p className="num text-[11px] text-mist">
                            {fmtTime(ride.plannedDep ?? ride.date)}
                            {ride.plannedArr ? ` – ${fmtTime(ride.actualArr ?? ride.plannedArr)}` : ''}
                            {delay !== null && ` · Abf. ${fmtDelay(delay)}`}
                            {arrDelay !== null && arrDelay > 0 && ` · An. +${arrDelay}`}
                            {ride.operator && ` · ${ride.operator}`}
                          </p>
                        </div>
                        <span className="num shrink-0 text-sm font-semibold text-white">
                          {ride.distanceKm ? `${Math.round(ride.distanceKm)} km` : ''}
                          {ride.approximate && <span className="align-super text-[9px] text-mist">≈</span>}
                        </span>
                        <div className="flex shrink-0 gap-1">
                          {ride.from.id && (
                            <button
                              type="button"
                              title="Startbahnhof öffnen"
                              onClick={() => {
                                go(
                                  `/station/${encodeURIComponent(ride.from.id!)}?name=${encodeURIComponent(
                                    ride.from.name,
                                  )}`,
                                )
                              }}
                              className="rounded-lg border border-edge px-2 py-1 text-[10px] font-semibold text-mist hover:text-white"
                            >
                              ↧
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (confirmDelete === ride.id) {
                                void remove(ride.id).catch((e: unknown) =>
                                  window.alert(e instanceof Error ? e.message : 'Löschen fehlgeschlagen'),
                                )
                                setConfirmDelete(null)
                              } else {
                                setConfirmDelete(ride.id)
                              }
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                              confirmDelete === ride.id
                                ? 'border-late bg-late/20 text-red-200'
                                : 'border-edge text-mist hover:text-white'
                            }`}
                          >
                            {confirmDelete === ride.id ? 'Sicher?' : 'Löschen'}
                          </button>
                        </div>
                      </div>
                      {editingNote !== ride.id && ride.note && (
                        <p className="mt-1 text-[11px] text-mist">{ride.note}</p>
                      )}
                      {editingNote === ride.id ? (
                        <div className="mt-1.5 flex gap-2">
                          <input
                            autoFocus
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            className="flex-1 rounded-lg border border-edge bg-night px-2.5 py-1.5 text-xs text-white outline-none focus:border-brand/60"
                            placeholder="Notiz …"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = { ...ride, note: noteDraft.trim() || undefined }
                              void update(next).catch((e: unknown) =>
                                window.alert(e instanceof Error ? e.message : 'Speichern fehlgeschlagen'),
                              )
                              setEditingNote(null)
                            }}
                            className="rounded-lg bg-edge px-2.5 py-1.5 text-[10px] font-bold text-white"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNote(ride.id)
                            setNoteDraft(ride.note ?? '')
                          }}
                          className="mt-1 text-[10px] text-mist/70 hover:text-white"
                        >
                          {ride.note ? 'Notiz bearbeiten' : '+ Notiz'}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {dialogOpen && (
        <ManualRideDialog
          onClose={() => setDialogOpen(false)}
          onSave={(ride) => add(ride)}
        />
      )}
      <p className="flex items-center gap-1 text-[10px] text-mist/60">
        <StateChip state="SERVER" /> Fahrten liegen pro Nutzerkonto auf dem Server (data/rides) – Export schafft
        zusätzlich lokale Kopien.
      </p>
    </div>
  )
}
