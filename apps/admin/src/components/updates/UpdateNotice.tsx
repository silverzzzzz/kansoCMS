import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { updatesQuery } from '../../api/queries.ts'
import { UpdateFlags } from './UpdateFlags.tsx'

const linkClass =
  'text-neutral-950 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-950'

/**
 * Dashboard notice for administrators: a newer kansoCMS exists. It stays
 * until the site runs that version; the update itself happens outside the
 * admin (設定 → 更新 explains how). Renders nothing while loading, on an
 * error, and when the site is up to date.
 */
export function UpdateNotice() {
  const updates = useQuery(updatesQuery).data
  const latest = updates?.releases[0]
  if (!updates || !latest) return null
  const behind = updates.releases.length
  // Strings, not JSX text: the formatter's line breaks would add or drop spaces.
  const status =
    (behind > 1
      ? `このサイトは ${updates.current} で、${behind} つ前のバージョンです。`
      : `このサイトは ${updates.current} です。`) +
    (updates.security ? 'セキュリティの修正が含まれるため、早めの更新をおすすめします。' : '')

  return (
    <section
      aria-labelledby="update-notice-title"
      className={`border bg-white p-5 ${updates.security ? 'border-red-300' : 'border-neutral-200'}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="update-notice-title" className="font-semibold text-neutral-950">
          新しいバージョン {latest.version} があります
        </h2>
        <UpdateFlags
          security={updates.security}
          migrations={updates.migrations}
          breaking={updates.breaking}
        />
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">{status}</p>
      {latest.summary && (
        <p className="mt-1 max-w-2xl text-sm leading-6 text-neutral-600">
          {`${latest.version} の内容: ${latest.summary}`}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium">
        <a href={latest.notesUrl} target="_blank" rel="noreferrer" className={linkClass}>
          リリースノート
        </a>
        {updates.guideUrl && (
          <a href={updates.guideUrl} target="_blank" rel="noreferrer" className={linkClass}>
            更新の手順
          </a>
        )}
        <Link to="/settings" hash="updates-settings" className={linkClass}>
          詳しく見る
        </Link>
      </div>
    </section>
  )
}
