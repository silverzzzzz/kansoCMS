import { addDays, todayIn } from '@kanso/shared'
import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useId } from 'react'
import { api } from '../../api/client.ts'
import {
  bookingsListQuery,
  calendarSettingsQuery,
  pagesListQuery,
  postsListQuery,
  postTypesQuery,
  starterQuery,
} from '../../api/queries.ts'
import { unwrap } from '../../api/request.ts'
import { bookingWhen } from '../../components/bookings/labels.tsx'
import { browserTimeZone } from '../../components/calendar/labels.ts'
import { buttonClass } from '../../components/ui.tsx'
import { UpdateNotice } from '../../components/updates/UpdateNotice.tsx'

const shortDate = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function formatShort(value: string | null | undefined): string {
  return value ? shortDate.format(new Date(value)) : ''
}

type DashboardItem = {
  key: string
  title: string
  meta: string
  link?: { to: '/posts/$id' | '/pages/$id' | '/bookings/$id'; id: number }
}

/** How far ahead the dashboard lists bookings, today included. */
const UPCOMING_DAYS = 7

function DashboardList({
  title,
  empty,
  items,
  more,
}: {
  title: string
  empty: string
  items: DashboardItem[]
  more?: { to: '/posts' | '/activity' | '/bookings'; label: string }
}) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="border border-neutral-200 bg-white">
      <div className="flex items-baseline justify-between gap-3 border-b border-neutral-200 px-5 py-3">
        <h2 id={headingId} className="font-semibold text-neutral-950">
          {title}
        </h2>
        {more && (
          <Link to={more.to} className="text-sm underline underline-offset-4">
            {more.label}
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-6 text-sm text-neutral-600">{empty}</p>
      ) : (
        <ul className="divide-y divide-neutral-200">
          {items.map((item) => (
            <li key={item.key} className="relative px-5 py-3 hover:bg-neutral-50">
              {item.link ? (
                <Link
                  to={item.link.to}
                  params={{ id: String(item.link.id) }}
                  className="text-sm font-medium underline-offset-4 outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:after:ring-2 focus-visible:after:ring-neutral-950 focus-visible:after:ring-inset"
                >
                  {item.title || '(タイトルなし)'}
                </Link>
              ) : (
                <p className="text-sm text-neutral-950">{item.title}</p>
              )}
              <p className="mt-0.5 text-xs text-neutral-600">{item.meta}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export const Route = createFileRoute('/_auth/')({
  component: DashboardPage,
})

function DashboardPage() {
  const { user } = Route.useRouteContext()
  const isAdmin = user.role === 'admin'
  const starter = useQuery({ ...starterQuery, enabled: isAdmin })
  const types = useQuery(postTypesQuery).data?.items ?? []
  const shown = types.slice(0, 4)
  const listOf = (status: 'draft' | 'scheduled') =>
    shown.map((type) => postsListQuery({ type: type.slug, status, perPage: '5' }))
  const postDrafts = useQueries({ queries: listOf('draft') })
  const postScheduled = useQueries({ queries: listOf('scheduled') })
  const pageDrafts = useQuery(pagesListQuery({ status: 'draft', perPage: '5' }))
  const pageScheduled = useQuery(pagesListQuery({ status: 'scheduled', perPage: '5' }))
  const activity = useQuery({
    queryKey: ['activity', 'recent'],
    queryFn: () => unwrap(api.activity.$get({ query: { limit: '5' } })),
    enabled: isAdmin,
  })
  // Bookings come with the calendar; without it the dashboard does not mention them.
  const bookingsOn = useQuery(calendarSettingsQuery).data?.enabled === true
  const today = todayIn(browserTimeZone())
  const upcoming = useQuery({
    ...bookingsListQuery({ from: today, to: addDays(today, UPCOMING_DAYS - 1) }),
    enabled: bookingsOn,
  })
  const upcomingItems: DashboardItem[] = (upcoming.data?.items ?? [])
    .filter((item) => item.status !== 'cancelled')
    .slice(0, 6)
    .map((item) => ({
      key: `booking-${item.id}`,
      title: item.customer || '(名前なし)',
      meta: `${bookingWhen(item)} ・ ${item.formName}${item.status === 'pending' ? ' ・ 確認待ち' : ''}`,
      link: { to: '/bookings/$id', id: item.id },
    }))

  const postItems = (results: typeof postDrafts) =>
    results.flatMap((result, index) =>
      (result.data?.items ?? []).map((item) => ({ item, typeName: shown[index]?.name ?? '投稿' })),
    )
  const drafts: DashboardItem[] = [
    ...postItems(postDrafts).map(({ item, typeName }) => ({ item, kind: typeName })),
    ...(pageDrafts.data?.items ?? []).map((item) => ({ item, kind: '固定ページ' })),
  ]
    .sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, 6)
    .map(({ item, kind }) => ({
      key: `${kind}-${item.id}`,
      title: item.title,
      meta: `${kind} ・ ${formatShort(item.updatedAt)} に更新`,
      link: { to: kind === '固定ページ' ? '/pages/$id' : '/posts/$id', id: item.id },
    }))
  const scheduled: DashboardItem[] = [
    ...postItems(postScheduled).map(({ item, typeName }) => ({ item, kind: typeName })),
    ...(pageScheduled.data?.items ?? []).map((item) => ({ item, kind: '固定ページ' })),
  ]
    .sort((a, b) => (a.item.publishedAt ?? '').localeCompare(b.item.publishedAt ?? ''))
    .slice(0, 6)
    .map(({ item, kind }) => ({
      key: `${kind}-${item.id}`,
      title: item.title,
      meta: `${kind} ・ ${formatShort(item.publishedAt)} に公開`,
      link: { to: kind === '固定ページ' ? '/pages/$id' : '/posts/$id', id: item.id },
    }))

  return (
    <div className="flex flex-col gap-8">
      {/* For screen readers; the navigation shows sighted users which screen this is. */}
      <h1 className="sr-only">ダッシュボード</h1>

      {isAdmin && <UpdateNotice />}

      {starter.data?.installed && (
        <section className="border border-neutral-200 bg-white p-5">
          <h2 className="font-semibold text-neutral-950">サンプルサイトが入っています</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">
            トップページや会社概要、お知らせのサンプルを、あなたのサイトの内容に書き換えていきましょう。不要になったら「設定」の「サンプルサイト」から削除できます。
          </p>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium">
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="text-neutral-950 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-950"
            >
              サイトを見る
            </a>
            {starter.data.homePageId !== null && (
              <Link
                to="/customize"
                search={{ page: starter.data.homePageId }}
                className="text-neutral-950 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-950"
              >
                トップページをカスタマイズ
              </Link>
            )}
            <Link
              to="/settings"
              className="text-neutral-950 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-950"
            >
              サンプルの管理
            </Link>
          </div>
        </section>
      )}

      <section aria-labelledby="dashboard-create">
        <h2 id="dashboard-create" className="sr-only">
          新規作成
        </h2>
        <div className="flex flex-wrap gap-2">
          {types.slice(0, 3).map((type, index) => (
            <Link
              key={type.id}
              to="/posts/new"
              search={{ type: type.slug }}
              className={buttonClass(index === 0 ? 'primary' : 'secondary')}
            >
              ＋ {type.name}を書く
            </Link>
          ))}
          <Link to="/pages/new" className={buttonClass(types.length ? 'secondary' : 'primary')}>
            ＋ 固定ページを作る
          </Link>
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {bookingsOn && (
          <DashboardList
            title="近い予約"
            empty={`今日から ${UPCOMING_DAYS} 日間の予約はありません。`}
            items={upcomingItems}
            more={{ to: '/bookings', label: '予約の一覧へ' }}
          />
        )}
        <DashboardList
          title="下書き"
          empty="下書きはありません。"
          items={drafts}
          more={{ to: '/posts', label: '投稿の一覧へ' }}
        />
        <DashboardList title="公開予定" empty="予約している記事はありません。" items={scheduled} />
        {isAdmin && (
          <DashboardList
            title="最近の変更"
            empty="まだ記録がありません。"
            items={(activity.data?.items ?? []).map((row) => ({
              key: `activity-${row.id}`,
              title: row.summary,
              meta: `${row.actor} ・ ${formatShort(row.createdAt)}`,
            }))}
            more={{ to: '/activity', label: 'アクティビティを見る' }}
          />
        )}
      </div>
    </div>
  )
}
