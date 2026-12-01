import {
  addMonths,
  type CalendarDay,
  type CalendarEntry,
  calendarDay,
  calendarMonthSchema,
  calendarSettingsSchema,
  monthWeeks,
  todayIn,
  weekdayOf,
} from '@kanso/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { calendarEntriesQuery, calendarSettingsQuery } from '../../../api/queries.ts'
import {
  browserTimeZone,
  formatDayLabel,
  formatMonth,
  hoursLabel,
  orderedWeekdays,
  WEEKDAY_LABELS,
} from '../../../components/calendar/labels.ts'
import { PageHeading } from '../../../components/PageHeading.tsx'
import { Alert, buttonClass } from '../../../components/ui.tsx'

type CalendarSearch = { month?: string }

export const Route = createFileRoute('/_auth/calendar/')({
  validateSearch: (search: Record<string, unknown>): CalendarSearch => ({
    month:
      typeof search.month === 'string' && calendarMonthSchema.safeParse(search.month).success
        ? search.month
        : undefined,
  }),
  component: CalendarPage,
})

const linkClass = 'underline underline-offset-4 hover:text-neutral-950'

function EntryLink({ entry }: { entry: CalendarEntry }) {
  if (entry.imported) {
    // From the external calendar (設定 → 外部カレンダー): changed there, not here.
    return (
      <span
        className={`block truncate text-left text-xs leading-5 ${entry.kind === 'closed' ? 'text-red-800' : 'text-neutral-700'}`}
        title={`${entry.title} (外部カレンダーから取り込んだ予定)`}
      >
        {entry.startTime && <span className="tabular-nums">{entry.startTime} </span>}
        {entry.title || '休み'}
        <span className="ml-1 text-neutral-500">(取り込み)</span>
      </span>
    )
  }
  return (
    <Link
      to="/calendar/$id"
      params={{ id: String(entry.id) }}
      className={`block truncate text-left text-xs leading-5 hover:underline ${entry.published ? 'text-neutral-950' : 'text-neutral-500'}`}
      title={entry.title}
    >
      {entry.startTime && <span className="tabular-nums">{entry.startTime} </span>}
      {entry.title}
      {!entry.published && <span className="ml-1 text-neutral-500">(非公開)</span>}
    </Link>
  )
}

function DayDetails({ day, showHours = true }: { day: CalendarDay; showHours?: boolean }) {
  const hours = showHours ? hoursLabel(day) : null
  return (
    <>
      {hours && (
        <p
          className={`text-xs leading-5 ${day.closed ? 'font-medium text-red-800' : 'text-neutral-600'}`}
        >
          {hours}
        </p>
      )}
      {day.events.map((entry) => (
        <EntryLink key={entry.id} entry={entry} />
      ))}
    </>
  )
}

function CalendarPage() {
  const { month: searched } = Route.useSearch()
  const { user } = Route.useRouteContext()
  const today = todayIn(browserTimeZone())
  const month = searched ?? today.slice(0, 7)
  const settings = useQuery(calendarSettingsQuery).data ?? calendarSettingsSchema.parse({})
  const weeks = monthWeeks(month, settings.weekStartsOn)
  const from = weeks[0]?.[0] ?? `${month}-01`
  const to = weeks.at(-1)?.at(-1) ?? `${month}-28`
  const entries = useQuery({ ...calendarEntriesQuery(from, to), placeholderData: keepPreviousData })
  const items = entries.data ?? []
  const days = weeks.map((week) => week.map((date) => calendarDay(date, settings, items)))
  const monthDays = days.flat().filter((day) => day.date.startsWith(month))
  const ordered = orderedWeekdays(settings.weekStartsOn)
  const addDate = today.startsWith(month) ? today : `${month}-01`

  return (
    <div>
      <PageHeading
        title="カレンダー"
        description="予定・休業日・特別な営業時間を登録します。本文の「挿入」から、公開ページにカレンダーを置けます。"
        actions={
          <Link to="/calendar/new" search={{ date: addDate }} className={buttonClass('primary')}>
            ＋ 予定を追加
          </Link>
        }
      />

      {!settings.enabled && (
        <div className="mt-6">
          <Alert tone="info">
            カレンダーは使わない設定になっているため、公開ページには表示されません。
            {user.role === 'admin' ? (
              <>
                {' '}
                <Link to="/settings" hash="calendar-settings" className={linkClass}>
                  設定のカレンダー
                </Link>
                で「使う」にすると表示されます。
              </>
            ) : (
              ' 表示するには、管理者が設定で有効にします。'
            )}
          </Alert>
        </div>
      )}

      <nav
        aria-label="表示する月"
        className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
      >
        <Link to="/calendar" search={{ month: addMonths(month, -1) }} className={linkClass}>
          ← 前の月
        </Link>
        <h2 className="text-lg font-semibold text-neutral-950" aria-live="polite">
          {formatMonth(month)}
        </h2>
        <Link to="/calendar" search={{ month: addMonths(month, 1) }} className={linkClass}>
          次の月 →
        </Link>
        {!today.startsWith(month) && (
          <Link to="/calendar" search={{}} className={linkClass}>
            今月
          </Link>
        )}
      </nav>

      <div
        className={`mt-4 transition-opacity ${entries.isPlaceholderData ? 'opacity-60' : ''}`}
        aria-busy={entries.isFetching}
      >
        {entries.error && <Alert tone="error">予定を読み込めませんでした。</Alert>}

        {/* Wide screens: the month as a table. */}
        <table className="hidden w-full table-fixed border-collapse border border-neutral-200 bg-white md:table">
          <caption className="sr-only">{formatMonth(month)}</caption>
          <thead>
            <tr>
              {ordered.map((weekday) => (
                <th
                  key={weekday}
                  scope="col"
                  className={`border border-neutral-200 bg-neutral-50 py-2 text-xs font-medium ${weekday === 'sun' ? 'text-red-800' : weekday === 'sat' ? 'text-blue-800' : 'text-neutral-700'}`}
                >
                  {WEEKDAY_LABELS[weekday]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((week) => (
              <tr key={week[0]?.date}>
                {week.map((day) => {
                  const inMonth = day.date.startsWith(month)
                  const isToday = day.date === today
                  return (
                    <td
                      key={day.date}
                      aria-current={isToday ? 'date' : undefined}
                      className={`h-28 border border-neutral-200 p-1.5 align-top ${inMonth ? (day.closed ? 'bg-red-50/60' : '') : 'bg-neutral-50'}`}
                    >
                      <Link
                        to="/calendar/new"
                        search={{ date: day.date }}
                        aria-label={`${formatDayLabel(day.date)}に予定を追加`}
                        className={`inline-grid size-7 place-items-center text-sm tabular-nums hover:bg-neutral-100 ${isToday ? 'bg-neutral-950 font-semibold text-white hover:bg-neutral-800' : inMonth ? 'text-neutral-950' : 'text-neutral-500'}`}
                      >
                        {Number(day.date.slice(8, 10))}
                      </Link>
                      <div className="mt-1 space-y-0.5">
                        <DayDetails day={day} showHours={inMonth} />
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Narrow screens: the days of the month as a list. */}
        <ol className="divide-y divide-neutral-200 border border-neutral-200 bg-white md:hidden">
          {monthDays.map((day) => {
            const weekday = weekdayOf(day.date)
            const isToday = day.date === today
            return (
              <li
                key={day.date}
                aria-current={isToday ? 'date' : undefined}
                className={`flex gap-3 px-3 py-2.5 ${day.closed ? 'bg-red-50/60' : ''}`}
              >
                <Link
                  to="/calendar/new"
                  search={{ date: day.date }}
                  aria-label={`${formatDayLabel(day.date)}に予定を追加`}
                  className={`w-14 shrink-0 text-sm tabular-nums ${isToday ? 'font-semibold underline underline-offset-4' : ''} ${weekday === 'sun' ? 'text-red-800' : weekday === 'sat' ? 'text-blue-800' : 'text-neutral-950'}`}
                >
                  {Number(day.date.slice(8, 10))} ({WEEKDAY_LABELS[weekday]})
                </Link>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <DayDetails day={day} />
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
