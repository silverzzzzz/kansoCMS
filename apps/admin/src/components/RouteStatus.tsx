import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { type ErrorComponentProps, Link, useRouter, useRouterState } from '@tanstack/react-router'
import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react'
import { ApiError, errorMessage, isConnectionError } from '../api/errors.ts'
import { AdminErrorPage } from './AdminErrorPage.tsx'
import { BrandLogo } from './BrandLogo.tsx'
import { Button, buttonClass } from './ui.tsx'

/** True below the signed-in layout, where the header and sidebar are already on screen. */
export const AdminShell = createContext(false)

export type RecordKind =
  | 'post'
  | 'page'
  | 'form'
  | 'submission'
  | 'menu'
  | 'postType'
  | 'calendarEntry'
  | 'staff'
  | 'booking'

const records: Record<
  RecordKind,
  {
    what: string
    list:
      | '/posts'
      | '/pages'
      | '/forms'
      | '/menus'
      | '/post-types'
      | '/calendar'
      | '/bookings'
      | '/bookings/staff'
    listLabel: string
    trash?: boolean
  }
> = {
  post: { what: '投稿', list: '/posts', listLabel: '投稿の一覧へ', trash: true },
  page: { what: '固定ページ', list: '/pages', listLabel: '固定ページの一覧へ', trash: true },
  form: { what: 'フォーム', list: '/forms', listLabel: 'フォームの一覧へ' },
  submission: { what: '送信', list: '/forms', listLabel: 'フォームの一覧へ' },
  menu: { what: 'メニュー', list: '/menus', listLabel: 'メニューの一覧へ' },
  postType: { what: '投稿タイプ', list: '/post-types', listLabel: '投稿タイプの一覧へ' },
  calendarEntry: { what: '予定', list: '/calendar', listLabel: 'カレンダーへ' },
  staff: { what: '担当者', list: '/bookings/staff', listLabel: '担当者の一覧へ' },
  booking: { what: '予約', list: '/bookings', listLabel: '予約の一覧へ' },
}

function Panel({
  title,
  children,
  actions,
}: {
  title: string
  children: ReactNode
  actions: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <section className="mx-auto mt-2 max-w-xl border border-neutral-200 bg-white p-6 sm:mt-8 sm:p-8">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-balance text-2xl font-semibold tracking-tight outline-none [word-break:auto-phrase]"
      >
        {title}
      </h1>
      <p className="mt-2 text-sm leading-6 text-neutral-600 [word-break:auto-phrase]">{children}</p>
      <div className="mt-6 flex flex-wrap gap-2">{actions}</div>
    </section>
  )
}

/** Outside the layout (signed out, or before the layout could load). */
function NotFoundScreen() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-100 px-5 py-12 text-neutral-950">
      <section className="w-full max-w-md border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <BrandLogo />
        <h1
          ref={heading}
          tabIndex={-1}
          className="mt-5 text-balance text-2xl font-semibold tracking-tight outline-none"
        >
          ページが見つかりません
        </h1>
        <p className="mt-2 text-sm leading-6 text-neutral-600">
          URL が間違っているか、ページが移動した可能性があります。
        </p>
        <Link to="/" className={`mt-6 w-full ${buttonClass()}`}>
          管理画面のトップへ
        </Link>
      </section>
    </main>
  )
}

/**
 * Unknown admin URLs and records that no longer exist. Inside the layout the
 * navigation stays usable, so the panel only explains and links back.
 */
export function NotFoundPanel(props: { data?: unknown }) {
  const inShell = useContext(AdminShell)
  if (!inShell) return <NotFoundScreen />
  const data = props.data
  const kind =
    data && typeof data === 'object' && 'kind' in data ? (data.kind as RecordKind) : undefined
  const record = kind ? records[kind] : undefined
  if (record) {
    return (
      <Panel
        title={`この${record.what}は見つかりません`}
        actions={
          <>
            <Link to={record.list} className={buttonClass()}>
              {record.listLabel}
            </Link>
            <Link to="/" className={buttonClass('secondary')}>
              ダッシュボードへ
            </Link>
          </>
        }
      >
        削除されたか、URL が間違っている可能性があります。
        {record.trash && 'ゴミ箱に移したものは、一覧の「ゴミ箱」から元に戻せます。'}
      </Panel>
    )
  }
  return (
    <Panel
      title="ページが見つかりません"
      actions={
        <Link to="/" className={buttonClass()}>
          ダッシュボードへ
        </Link>
      }
    >
      URL が間違っているか、ページが移動した可能性があります。
    </Panel>
  )
}

/** A screen whose data could not load. The layout stays; the panel offers a retry. */
export function RouteErrorPanel({ error, reset }: ErrorComponentProps) {
  const inShell = useContext(AdminShell)
  const router = useRouter()
  const { reset: resetQueries } = useQueryErrorResetBoundary()
  const pending = useRouterState({ select: (state) => state.status === 'pending' })
  if (!inShell) return <AdminErrorPage error={error} />

  const forbidden = error instanceof ApiError && error.status === 403
  const title = isConnectionError(error)
    ? 'サーバーに接続できません'
    : forbidden
      ? 'この画面は管理者だけが使えます'
      : '画面を表示できませんでした'
  return (
    <Panel
      title={title}
      actions={
        <>
          {!forbidden && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                resetQueries()
                reset()
                void router.invalidate()
              }}
            >
              {pending ? '読み込み中…' : '再試行'}
            </Button>
          )}
          <Link to="/" className={buttonClass(forbidden ? 'primary' : 'secondary')}>
            ダッシュボードへ
          </Link>
        </>
      }
    >
      {forbidden
        ? '設定やユーザーの管理には、管理者の権限が必要です。'
        : isConnectionError(error)
          ? '接続を確認して、もう一度お試しください。'
          : errorMessage(error, '少し時間をおいて、もう一度お試しください。')}
    </Panel>
  )
}
