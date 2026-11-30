import type { ReactNode } from 'react'

export function PageHeading({
  title,
  description,
  actions,
  eyebrow,
  badge,
}: {
  title: string
  description?: string
  actions?: ReactNode
  /** A small line above the title, such as a link back to the list. */
  eyebrow?: ReactNode
  /** Shown beside the title, such as the publishing state. */
  badge?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-5">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-sm text-neutral-600">{eyebrow}</div>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight text-balance text-neutral-950 [word-break:auto-phrase]">
            {title}
          </h1>
          {badge}
        </div>
        {description && <p className="mt-2 text-sm leading-6 text-neutral-600">{description}</p>}
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
