/** What an update involves, as small labels: the same three marks the changelog uses. */
export function UpdateFlags({
  security,
  migrations,
  breaking,
}: {
  security: boolean
  migrations: boolean
  breaking: boolean
}) {
  const flags: [string, string][] = []
  if (security) flags.push(['セキュリティ', 'border-red-300 bg-red-50 text-red-900'])
  if (migrations) flags.push(['DB の更新', 'border-amber-300 bg-amber-50 text-amber-900'])
  if (breaking) flags.push(['要確認', 'border-amber-300 bg-amber-50 text-amber-900'])
  if (flags.length === 0) return null
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {flags.map(([label, tone]) => (
        <span
          key={label}
          className={`inline-flex shrink-0 items-center border px-2 py-0.5 text-xs font-medium ${tone}`}
        >
          {label}
        </span>
      ))}
    </span>
  )
}
