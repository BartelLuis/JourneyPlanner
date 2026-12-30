interface BarDatum {
  label: string
  value: number
  title?: string
}

export default function BarChart({
  data,
  color = '#ec0016',
  unit = '',
  formatValue,
  onPick,
  selected,
}: {
  data: BarDatum[]
  color?: string
  unit?: string
  formatValue?: (v: number) => string
  onPick?: (index: number) => void
  selected?: number | null
}) {
  const max = Math.max(...data.map((d) => d.value), 0.0001)
  const fmt = formatValue ?? ((v: number) => (v ? v.toLocaleString('de-DE', { maximumFractionDigits: v < 100 ? 1 : 0 }) : ''))
  return (
    <div className="flex items-end gap-1.5" style={{ height: 170 }}>
      {data.map((d, i) => {
        const pct = Math.max((d.value / max) * 100, d.value > 0 ? 3 : 0.5)
        return (
          <button
            type="button"
            key={`${d.label}${i}`}
            title={d.title ?? `${d.label}: ${fmt(d.value)}${unit}`}
            onClick={onPick ? () => onPick(i) : undefined}
            className="group flex h-full flex-1 cursor-default flex-col items-center justify-end gap-1"
          >
            <span
              className={`num text-[10px] leading-none transition ${
                d.value > 0 ? 'text-mist group-hover:text-white' : 'text-transparent'
              }`}
            >
              {fmt(d.value)}
            </span>
            <span
              className="w-full rounded-t-md transition-all group-hover:brightness-125"
              style={{
                height: `${pct}%`,
                minWidth: 4,
                backgroundColor: selected === i ? '#ffffff' : color,
                opacity: selected === i ? 1 : d.value > 0 ? 0.85 : 0.12,
              }}
            />
            <span className="truncate text-[10px] text-mist">{d.label}</span>
          </button>
        )
      })}
    </div>
  )
}
