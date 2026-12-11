export function YearSelect({
  value,
  years,
  onChange,
}: {
  value: string
  years: string[]
  onChange: (value: string) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="reporting-year" className="text-xs font-medium text-soft-sea-glass">
        Reporting year
      </label>
      <select
        id="reporting-year"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 min-h-11 rounded-[10px] border border-atmospheric-teal bg-forest-shadow/70 px-3 text-sm text-paper"
      >
        <option value="">All years</option>
        {years.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </div>
  )
}