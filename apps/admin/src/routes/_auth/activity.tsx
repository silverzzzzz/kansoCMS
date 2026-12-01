import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { api } from '../../api/client.ts'
import { errorMessage } from '../../api/errors.ts'
import { unwrap } from '../../api/request.ts'
import { PageHeading } from '../../components/PageHeading.tsx'
import { Alert, EmptyState } from '../../components/ui.tsx'

export const Route = createFileRoute('/_auth/activity')({
  component: ActivityPage,
})

const formatDateTime = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** The admin's name for each `targetType` the server logs. */
const TARGET_LABELS: Record<string, string> = {
  api_key: 'API キー',
  auth: 'ログイン',
  backup: 'バックアップ',
  booking: '予約',
  calendar_entry: 'カレンダー',
  category: 'カテゴリ',
  form: 'フォーム',
  import: '取り込み',
  media: 'メディア',
  menu: 'メニュー',
  page: '固定ページ',
  passkey: 'パスキー',
  passkey_link: 'ログイン用リンク',
  post: '投稿',
  post_type: '投稿タイプ',
  redirect: 'リダイレクト',
  settings: '設定',
  staff: '担当者',
  share_link: '共有リンク',
  starter: 'サンプルサイト',
  tag: 'タグ',
  user: 'ユーザー',
}

const linkClass = 'underline underline-offset-2 hover:text-neutral-950'

/** Where to look at the target now. Removed records link to the list (or nowhere). */
function targetLink(type: string, id: string | number | null, action: string): ReactNode {
  const label = TARGET_LABELS[type] ?? type
  const record = id !== null && action !== 'purge' && action !== 'trash' && action !== 'delete'
  const param = { id: String(id) }
  switch (type) {
    case 'post':
      if (action === 'trash') {
        return (
          <Link to="/posts" search={{ trashed: true }} className={linkClass}>
            {label} (ゴミ箱)
          </Link>
        )
      }
      return record ? (
        <Link to="/posts/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        label
      )
    case 'page':
      if (action === 'trash') {
        return (
          <Link to="/pages" className={linkClass}>
            {label} (ゴミ箱)
          </Link>
        )
      }
      return record ? (
        <Link to="/pages/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        label
      )
    case 'form':
      return record ? (
        <Link to="/forms/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        label
      )
    case 'menu':
      return record ? (
        <Link to="/menus/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        label
      )
    case 'post_type':
      return record ? (
        <Link to="/post-types/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        label
      )
    case 'calendar_entry':
      return record ? (
        <Link to="/calendar/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        <Link to="/calendar" className={linkClass}>
          {label}
        </Link>
      )
    case 'booking':
      return record ? (
        <Link to="/bookings/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        <Link to="/bookings" className={linkClass}>
          {label}
        </Link>
      )
    case 'staff':
      return record ? (
        <Link to="/bookings/staff/$id" params={param} className={linkClass}>
          {label}
        </Link>
      ) : (
        <Link to="/bookings/staff" className={linkClass}>
          {label}
        </Link>
      )
    case 'category':
      return (
        <Link to="/post-types" className={linkClass}>
          {label}
        </Link>
      )
    case 'media':
      return (
        <Link to="/media" className={linkClass}>
          {label}
        </Link>
      )
    case 'redirect':
      return (
        <Link to="/redirects" className={linkClass}>
          {label}
        </Link>
      )
    case 'tag':
      return (
        <Link to="/tags" className={linkClass}>
          {label}
        </Link>
      )
    case 'user':
    case 'passkey_link':
      return (
        <Link to="/users" className={linkClass}>
          {label}
        </Link>
      )
    case 'api_key':
      return (
        <Link to="/api-keys" className={linkClass}>
          {label}
        </Link>
      )
    case 'passkey':
      return (
        <Link to="/account" className={linkClass}>
          {label}
        </Link>
      )
    case 'settings':
    case 'starter':
      return (
        <Link to="/settings" className={linkClass}>
          {label}
        </Link>
      )
    case 'backup':
    case 'import':
      return (
        <Link to="/tools" className={linkClass}>
          {label}
        </Link>
      )
    default:
      return label
  }
}

/** Audit trail (T58): newest mutations first, capped at 100 rows. */
function ActivityPage() {
  const activity = useQuery({
    queryKey: ['activity'],
    queryFn: () => unwrap(api.activity.$get({ query: { limit: '100' } })),
  })
  const items = activity.data?.items ?? []

  return (
    <div>
      <PageHeading title="アクティビティ" description="最近の変更履歴 (最大 100 件)。" />
      {activity.error && (
        <div className="mt-6">
          <Alert tone="error">
            {errorMessage(activity.error, 'アクティビティを読み込めませんでした。')}
          </Alert>
        </div>
      )}
      {activity.isPending && <p className="mt-8 text-sm text-neutral-600">読み込み中…</p>}
      {!activity.isPending && !activity.error && items.length === 0 && (
        <div className="mt-8">
          <EmptyState>まだ記録がありません。</EmptyState>
        </div>
      )}
      {items.length > 0 && (
        <ol className="mt-8 divide-y divide-neutral-200 border border-neutral-200 bg-white">
          {items.map((row) => (
            <li
              key={row.id}
              className="grid gap-1 px-4 py-3 sm:grid-cols-[10.5rem_minmax(0,1fr)] sm:gap-4"
            >
              <time
                dateTime={row.createdAt}
                className="text-xs tabular-nums text-neutral-500 sm:pt-0.5 sm:text-sm"
              >
                {formatDateTime.format(new Date(row.createdAt))}
              </time>
              <div className="min-w-0">
                <p className="text-sm text-neutral-950">
                  {row.summary}
                  {row.count > 1 && <span className="ml-2 text-neutral-500">({row.count} 回)</span>}
                </p>
                <p className="mt-1 text-xs text-neutral-600">
                  {row.actor === 'anonymous' ? 'ログイン前の訪問者' : row.actor}
                  <span aria-hidden="true"> · </span>
                  {targetLink(row.targetType, row.targetId, row.action)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
