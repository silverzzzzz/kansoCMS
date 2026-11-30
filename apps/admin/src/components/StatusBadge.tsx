/** The publishing state in a word, coloured so a list or heading can be scanned. */
export function StatusBadge({
  status,
  publishedAt,
}: {
  status: string
  publishedAt?: string | null
}) {
  const scheduled =
    status === 'published' && !!publishedAt && new Date(publishedAt).getTime() > Date.now()
  const [label, tone] =
    status === 'scheduled' || scheduled
      ? ['予約', 'border-amber-300 bg-amber-50 text-amber-900']
      : status === 'published'
        ? ['公開中', 'border-green-300 bg-green-50 text-green-900']
        : ['下書き', 'border-neutral-300 bg-neutral-50 text-neutral-700']
  return (
    <span
      className={`inline-flex shrink-0 items-center border px-2 py-0.5 text-xs font-medium ${tone}`}
    >
      {label}
    </span>
  )
}
