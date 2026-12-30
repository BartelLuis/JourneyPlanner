import { useEffect, useMemo, useState } from 'react'
import BarChart from '../components/BarChart'
import LineBadge from '../components/LineBadge'
import { EmptyHint, Spinner, StatCard } from '../components/Ui'
import { fmtKm } from '../lib/format'
import type { Ride } from '../lib/storage'
import { useRides } from '../lib/useRides'
import {
  monthlySeries,
  productSplit,
  topLines,
  topStations,
  totals,
  yearsOf,
} from '../lib/stats'

export default function StatsView() {
  const { rides: ridesOrNull, error } = useRides()
  const rides: Ride[] = ridesOrNull ?? []
  const years = useMemo(() => yearsOf(rides), [rides])
  const lastYear = years.at(-1) ?? new Date().getFullYear()
  const [year, setYear] = useState<number>(lastYear)
  const [metric, setMetric] = useState<'km' | 'rides'>('km')

  useEffect(() => {
    if (years.length && !years.includes(year)) setYear(years[years.length - 1])
  }, [years, year])

  const monthly = useMemo(() => monthlySeries(rides, year), [rides, year])
  const yearly = useMemo(
    () =>
      yearsOf(rides).map((y) => {
        const series = monthlySeries(rides, y)
        return {
          year: y,
          km: series.reduce((s, m) => s + m.km, 0),
          rides: series.reduce((s, m) => s + m.rides, 0),
        }
      }),
    [rides],
  )
  const t = useMemo(() => totals(rides), [rides])
  const lines = useMemo(() => topLines(rides), [rides])
  const stations = useMemo(() => topStations(rides), [rides])
  const products = useMemo(() => productSplit(rides), [rides])

  const yearTotals = useMemo(() => {
    const series = monthlySeries(rides, year)
    return {
      km: series.reduce((s, m) => s + m.km, 0),
      rides: series.reduce((s, m) => s + m.rides, 0),
    }
  }, [rides, year])

  if (ridesOrNull === null) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-white">Statistik</h1>
        {error !== null ? (
          <div className="rounded-2xl border border-late/40 bg-late/10 px-4 py-3 text-sm text-red-200">
            Fahrten konnten nicht geladen werden ({error instanceof Error ? error.message : 'Fehler'}).
          </div>
        ) : (
          <Spinner label="Lade Fahrten …" />
        )}
      </div>
    )
  }

  if (rides.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-white">Statistik</h1>
        <EmptyHint>
          Noch keine Daten. Tracke Fahrten (Bahnhofstafel → Zug → „Fahrt merken”) oder trage sie{' '}
          <a href="#/rides" className="text-brand-soft hover:underline">
            manuell
          </a>{' '}
          ein.
        </EmptyHint>
      </div>
    )
  }

  const maxProductKm = Math.max(...products.map((p) => p.km), 1)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Statistik</h1>
          <p className="text-sm text-mist">Kilometer, Fahrten und Pünktlichkeit pro Monat &amp; Jahr</p>
        </div>
        <div className="flex gap-1.5">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                year === y ? 'bg-brand text-white' : 'border border-edge bg-panel text-mist hover:text-white'
              }`}
            >
              {y}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard label={`km in ${year}`} value={fmtKm(yearTotals.km)} accent />
        <StatCard label={`Fahrten ${year}`} value={yearTotals.rides} />
        <StatCard label="km gesamt" value={fmtKm(t.km)} />
        <StatCard label="Ø Verspätung" value={t.avgDelay !== null ? `${t.avgDelay} Min.` : '–'} />
        <StatCard
          label="Pünktlichkeit"
          value={t.onTimeShare !== null ? `${Math.round(t.onTimeShare * 100)} %` : '–'}
          sub="Abfahrt ≤ 2 Min. später"
        />
      </div>

      <section className="rounded-2xl border border-edge bg-panel p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">
            {metric === 'km' ? 'Kilometer pro Monat' : 'Fahrten pro Monat'} · {year}
          </h2>
          <div className="flex rounded-xl border border-edge bg-night p-1">
            <button
              type="button"
              onClick={() => setMetric('km')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${metric === 'km' ? 'bg-brand text-white' : 'text-mist hover:text-white'}`}
            >
              km
            </button>
            <button
              type="button"
              onClick={() => setMetric('rides')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${metric === 'rides' ? 'bg-brand text-white' : 'text-mist hover:text-white'}`}
            >
              Fahrten
            </button>
          </div>
        </div>
        <BarChart
          data={monthly.map((m) => ({
            label: m.label,
            value: metric === 'km' ? Math.round(m.km * 10) / 10 : m.rides,
            title: `${m.label} ${year}: ${fmtKm(m.km)} · ${m.rides} Fahrten`,
          }))}
        />
        <p className="num mt-3 text-right text-xs text-mist">
          Jahressumme: <strong className="text-white">{fmtKm(yearTotals.km)}</strong> ·{' '}
          {yearTotals.rides} Fahrten
        </p>
      </section>

      <section className="rounded-2xl border border-edge bg-panel p-5">
        <h2 className="mb-4 text-base font-bold text-white">Kilometer pro Jahr</h2>
        <BarChart
          color="#38bdf8"
          data={yearly.map((y) => ({
            label: String(y.year),
            value: Math.round(y.km),
            title: `${y.year}: ${fmtKm(y.km)} · ${y.rides} Fahrten`,
          }))}
          onPick={(i) => setYear(yearly[i].year)}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl border border-edge bg-panel p-5">
          <h2 className="mb-3 text-base font-bold text-white">Top-Linien</h2>
          {lines.length === 0 && <p className="text-sm text-mist">–</p>}
          <ul className="space-y-2">
            {lines.map((l) => (
              <li key={`${l.mode}${l.line}`} className="flex items-center gap-2">
                <LineBadge mode={l.mode} line={l.line} compact />
                <div className="min-w-0 flex-1">
                  <div className="h-1.5 overflow-hidden rounded-full bg-edge">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${(l.count / lines[0].count) * 100}%` }}
                    />
                  </div>
                </div>
                <span className="num shrink-0 text-xs text-mist">
                  {l.count}× · {Math.round(l.km)} km
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-edge bg-panel p-5">
          <h2 className="mb-3 text-base font-bold text-white">nach Produkt</h2>
          {products.length === 0 && <p className="text-sm text-mist">–</p>}
          <ul className="space-y-2.5">
            {products.map((p) => (
              <li key={p.mode} className="flex items-center gap-2">
                <LineBadge mode={p.mode} compact />
                <div className="min-w-0 flex-1">
                  <div className="h-1.5 overflow-hidden rounded-full bg-edge">
                    <div
                      className="h-full rounded-full bg-sky-400"
                      style={{ width: `${(p.km / maxProductKm) * 100}%` }}
                    />
                  </div>
                </div>
                <span className="num shrink-0 text-xs text-mist">
                  {Math.round(p.km)} km · {p.rides}×
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-edge bg-panel p-5">
          <h2 className="mb-3 text-base font-bold text-white">Top-Bahnhöfe</h2>
          {stations.length === 0 && <p className="text-sm text-mist">–</p>}
          <ul className="space-y-2">
            {stations.map((s) => (
              <li key={s.name} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate text-white">{s.name}</span>
                <span className="num shrink-0 text-xs text-mist">{s.count}×</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
