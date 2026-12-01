import type { CalendarFeedRule, CalendarFeedState, CalendarFeedWarning } from '@kanso/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../../api/client.ts'
import { errorMessage, fieldErrors } from '../../api/errors.ts'
import { calendarFeedQuery } from '../../api/queries.ts'
import { unwrap } from '../../api/request.ts'
import { formatDateTime } from '../../lib/datetime.ts'
import { TextField } from '../fields.tsx'
import { Alert, Button } from '../ui.tsx'

type View = Awaited<ReturnType<NonNullable<typeof calendarFeedQuery.queryFn>>>

const RULES: { value: CalendarFeedRule; label: string }[] = [
  { value: 'keyword', label: 'タイトルに次の言葉を含む終日の予定' },
  { value: 'allDay', label: '終日の予定すべて' },
  { value: 'none', label: 'なし (すべて予定として表示)' },
]

function errorText(error: NonNullable<CalendarFeedState['error']>): string {
  switch (error.code) {
    case 'http':
      return `カレンダーを読み込めませんでした (HTTP ${error.status ?? '?'})。アドレスが正しいか、カレンダーが公開されているかを確かめてください。`
    case 'network':
      return 'カレンダーのアドレスに接続できませんでした。アドレスを確かめてください。'
    case 'too_large':
      return 'カレンダーが大きすぎて読み込めません (2 MB まで)。'
    case 'not_ical':
      return 'iCal の形式ではありませんでした。カレンダーの「iCal 形式」のアドレスを使ってください。'
  }
}

function warningText(warning: CalendarFeedWarning): string {
  switch (warning.code) {
    case 'rule':
      return `繰り返しのルールを読めない予定は取り込みませんでした: 「${warning.title ?? ''}」`
    case 'zone':
      return `タイムゾーンが分からない予定は、サイトのタイムゾーンで読みました: 「${warning.title ?? ''}」`
    case 'private':
      return `非公開の予定 ${warning.count ?? 0} 件は取り込んでいません。`
    case 'limit':
      return `予定が多いため、日付の早いものから 1000 件だけを取り込みました (全部で ${warning.count ?? 0} 件)。`
  }
}

function Status({ view }: { view: View }) {
  const { status } = view
  if (!view.settings.url) return null
  return (
    <div className="space-y-2 text-sm" aria-live="polite">
      {status.error && (
        <Alert tone="error">
          {errorText(status.error)}
          {status.count > 0 && ` 前回取り込んだ予定 ${status.count} 件はそのまま表示しています。`}
        </Alert>
      )}
      <p className="text-neutral-700">
        {status.importedAt
          ? `最後に取り込んだ日時: ${formatDateTime(status.importedAt)}・予定 ${status.count} 件`
          : 'まだ取り込めていません。'}
      </p>
      {status.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-neutral-600">
          {status.warnings.map((warning) => (
            <li key={`${warning.code}-${warning.title ?? ''}`}>{warningText(warning)}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FeedForm({ initial }: { initial: View }) {
  const queryClient = useQueryClient()
  const [url, setUrl] = useState(initial.settings.url ?? '')
  const [closedRule, setClosedRule] = useState(initial.settings.closedRule)
  const [closedKeyword, setClosedKeyword] = useState(initial.settings.closedKeyword)
  const [view, setView] = useState(initial)
  const done = async (next: View) => {
    setView(next)
    queryClient.setQueryData(calendarFeedQuery.queryKey, next)
    // The admin calendar shows imported entries too.
    await queryClient.invalidateQueries({ queryKey: ['calendar', 'entries'] })
  }
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.settings['calendar-feed'].$put({
          json: { url: url.trim() || null, closedRule, closedKeyword },
        }),
      ),
    onSuccess: done,
  })
  const refresh = useMutation({
    mutationFn: () => unwrap(api.settings['calendar-feed'].refresh.$post()),
    onSuccess: done,
  })
  const errors = fieldErrors(save.error)
  const busy = save.isPending || refresh.isPending

  return (
    <form
      aria-labelledby="calendar-feed"
      className="mt-8 space-y-5 border border-neutral-200 bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate()
      }}
    >
      <div>
        <h2 id="calendar-feed" className="scroll-mt-36 text-lg font-semibold">
          外部カレンダーの取り込み
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-neutral-600">
          Google
          カレンダーなどの予定を、このサイトのカレンダーに取り込みます。取り込んだ予定は、本文のカレンダーと予約の空きに反映されます。毎日
          1
          回読み直します。取り込んだ予定はこの管理画面では変更できないので、元のカレンダーで変更してください。
        </p>
      </div>
      <TextField
        label="iCal のアドレス"
        type="url"
        inputMode="url"
        placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
        value={url}
        error={errors.url ? 'https:// で始まるアドレスを入力してください。' : undefined}
        hint="Google カレンダーでは、カレンダーの「設定と共有」→「カレンダーの統合」にある「iCal 形式の公開 URL」(公開しているカレンダー) か「iCal 形式の非公開 URL」をコピーします。非公開 URL を知っている人は予定を読めるので、ほかの人に見せないでください。空にして保存すると、取り込みをやめ、取り込んだ予定も消えます。"
        onChange={(event) => setUrl(event.target.value)}
      />
      <fieldset>
        <legend className="text-sm font-medium text-neutral-800">休業日として扱う予定</legend>
        <p className="mt-1 text-xs leading-5 text-neutral-600">
          休業日にした日は、カレンダーに「休み」と出て、予約を受け付けません。時間の決まった予定は、いつも予定として表示します。
        </p>
        <div className="mt-2 space-y-2">
          {RULES.map((rule) => (
            <label key={rule.value} className="flex items-center gap-2 text-sm text-neutral-800">
              <input
                type="radio"
                name="closedRule"
                checked={closedRule === rule.value}
                onChange={() => setClosedRule(rule.value)}
              />
              {rule.label}
            </label>
          ))}
        </div>
        {closedRule === 'keyword' && (
          <div className="mt-3 max-w-xs">
            <TextField
              label="言葉"
              value={closedKeyword}
              maxLength={40}
              error={errors.closedKeyword ? '言葉を入力してください。' : undefined}
              hint="例: 「休」なら「定休日」「臨時休業」「お休み」が休業日になります。"
              onChange={(event) => setClosedKeyword(event.target.value)}
            />
          </div>
        )}
      </fieldset>
      {(save.error || refresh.error) && Object.keys(errors).length === 0 && (
        <Alert tone="error">
          {errorMessage(save.error ?? refresh.error, '保存できませんでした。')}
        </Alert>
      )}
      <Status view={view} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>
          {save.isPending ? '取り込んでいます…' : '保存して取り込む'}
        </Button>
        {view.settings.url && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? '取り込んでいます…' : '今すぐ取り込む'}
          </Button>
        )}
      </div>
    </form>
  )
}

/** 設定 → 外部カレンダー (Phase 21): administrators only, like the rest of the settings page. */
export function CalendarFeedSection() {
  const view = useQuery(calendarFeedQuery)
  if (view.error) {
    return (
      <section className="mt-8 border border-neutral-200 bg-white p-5">
        <h2 id="calendar-feed" className="scroll-mt-36 text-lg font-semibold">
          外部カレンダーの取り込み
        </h2>
        <p className="mt-2 text-sm text-red-700">設定を読み込めませんでした。</p>
        <Button type="button" variant="secondary" onClick={() => void view.refetch()}>
          再読み込み
        </Button>
      </section>
    )
  }
  if (!view.data) return null
  return <FeedForm initial={view.data} />
}
