import {
  addDays,
  addMonths,
  BOOKING_LIST_MAX,
  BOOKING_STATUSES,
  type BookingListItem,
  type BookingStatus,
  calendarMonthSchema,
  calendarSettingsSchema,
  monthWeeks,
  todayIn,
  weekdayOf,
} from '@kanso/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { api } from '../../../api/client.ts'
import { errorMessage } from '../../../api/errors.ts'
import {
  type BookingsListParams,
  bookingsListQuery,
  calendarSettingsQuery,
  formsListQuery,
} from '../../../api/queries.ts'
import { unwrap } from '../../../api/request.ts'
import {
  BOOKING_STATUS_LABELS,
  BookingStatusBadge,
  bookingWhen,
  bookingWith,
} from '../../../components/bookings/labels.tsx'
import {
  browserTimeZone,
  formatMonth,
  orderedWeekdays,
  WEEKDAY_LABELS,
} from '../../../components/calendar/labels.ts'
import { PageHeading } from '../../../components/PageHeading.tsx'
import { Alert, Button, buttonClass, EmptyState, inputClass } from '../../../components/ui.tsx'
import { notify } from '../../../lib/notices.ts'

type BookingsSearch = {
  month?: string
  view?: 'calendar'
  form?: number
  status?: BookingStatus
}

export const Route = createFileRoute('/_auth/bookings/')({
  validateSearch: (search: Record<string, unknown>): BookingsSearch => ({
    month:
      typeof search.month === 'string' && calendarMonthSchema.safeParse(search.month).success
        ? search.month
        : undefined,
    view: search.view === 'calendar' ? 'calendar' : undefined,
    form:
      typeof search.form === 'number' && Number.isSafeInteger(search.form) && search.form > 0
        ? search.form
        : undefined,
    status: BOOKING_STATUSES.find((status) => status === search.status),
  }),
  component: BookingsPage,
})

const linkClass = 'underline underline-offset-4 hover:text-neutral-950'
const tabClass = 'relative border px-3 py-1.5 text-sm font-medium'
const currentTabClass = 'z-10 border-neutral-950 bg-neutral-950 text-white'

/** The visitor's name, or a dash when the form asks for none. */
function customerLabel(item: BookingListItem): string {
  return item.customer || '(名前なし)'
}

function BookingsTable({
  items,
  confirming,
  onConfirm,
}: {
  items: BookingListItem[]
  confirming: number | null
  onConfirm: (item: BookingListItem) => void
}) {
  return (
    <div className="overflow-x-auto border border-neutral-200 bg-white">
      <table className="w-full min-w-3xl text-left text-sm">
        <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-600">
          <tr>
            <th className="px-4 py-3 font-medium">日時</th>
            <th className="px-4 py-3 font-medium">お客さん</th>
            <th className="px-4 py-3 font-medium">予約フォーム</th>
            <th className="px-4 py-3 font-medium">担当者・予定</th>
            <th className="px-4 py-3 text-right font-medium">数</th>
            <th className="px-4 py-3 font-medium">状態</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200">
          {items.map((item) => (
            <tr key={item.id} className={item.status === 'cancelled' ? 'text-neutral-500' : ''}>
              <td className="px-4 py-3 tabular-nums">
                <Link
                  to="/bookings/$id"
                  params={{ id: String(item.id) }}
                  className="font-medium underline underline-offset-4"
                >
                  {bookingWhen(item)}
                </Link>
              </td>
              <td className="max-w-48 truncate px-4 py-3">{customerLabel(item)}</td>
              <td className="px-4 py-3 text-neutral-600">{item.formName}</td>
              <td className="px-4 py-3 text-neutral-600">{bookingWith(item) || '—'}</td>
              <td className="px-4 py-3 text-right tabular-nums">{item.quantity}</td>
              <td className="px-4 py-3">
                <BookingStatusBadge status={item.status} />
              </td>
              <td className="px-4 py-3">
                {item.status === 'pending' && (
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    disabled={confirming === item.id}
                    onClick={() => onConfirm(item)}
                  >
                    確定する
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DayBookings({ items, date }: { items: BookingListItem[]; date: string }) {
  const today = items.filter((item) => item.startDate <= date && item.endDate >= date)
  return (
    <>
      {today.map((item) => (
        <Link
          key={item.id}
          to="/bookings/$id"
          params={{ id: String(item.id) }}
          title={`${bookingWhen(item)} ${customerLabel(item)} (${BOOKING_STATUS_LABELS[item.status]})`}
          className={`block truncate text-left text-xs leading-5 hover:underline ${item.status === 'cancelled' ? 'text-neutral-500 line-through' : 'text-neutral-950'}`}
        >
          {item.status === 'pending' && (
            <span
              aria-hidden="true"
              className="mr-1 inline-block size-1.5 bg-amber-500 align-middle"
            />
          )}
          {item.startTime && item.startDate === date && (
            <span className="tabular-nums">{item.startTime} </span>
          )}
          {customerLabel(item)}
          {item.status === 'pending' && <span className="sr-only"> (確認待ち)</span>}
        </Link>
      ))}
    </>
  )
}

function MonthView({
  month,
  today,
  weekStartsOn,
  items,
}: {
  month: string
  today: string
  weekStartsOn: 'sun' | 'mon'
  items: BookingListItem[]
}) {
  const weeks = monthWeeks(month, weekStartsOn)
  const days = weeks.flat().filter((date) => date.startsWith(month))
  return (
    <>
      {/* Wide screens: the month as a table. */}
      <table className="hidden w-full table-fixed border-collapse border border-neutral-200 bg-white md:table">
        <caption className="sr-only">{formatMonth(month)}の予約</caption>
        <thead>
          <tr>
            {orderedWeekdays(weekStartsOn).map((weekday) => (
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
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((date) => {
                const inMonth = date.startsWith(month)
                return (
                  <td
                    key={date}
                    aria-current={date === today ? 'date' : undefined}
                    className={`h-28 border border-neutral-200 p-1.5 align-top ${inMonth ? '' : 'bg-neutral-50'}`}
                  >
                    <span
                      className={`inline-grid size-7 place-items-center text-sm tabular-nums ${date === today ? 'bg-neutral-950 font-semibold text-white' : inMonth ? 'text-neutral-950' : 'text-neutral-500'}`}
                    >
                      {Number(date.slice(8, 10))}
                    </span>
                    {inMonth && (
                      <div className="mt-1 space-y-0.5">
                        <DayBookings items={items} date={date} />
                      </div>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Narrow screens: the days that have bookings, as a list. */}
      {items.length === 0 && (
        <div className="md:hidden">
          <EmptyState>この月の予約はありません。</EmptyState>
        </div>
      )}
      <ol
        className={`divide-y divide-neutral-200 border border-neutral-200 bg-white md:hidden ${items.length === 0 ? 'hidden' : ''}`}
      >
        {days
          .filter((date) => items.some((item) => item.startDate <= date && item.endDate >= date))
          .map((date) => {
            const weekday = weekdayOf(date)
            return (
              <li key={date} className="flex gap-3 px-3 py-2.5">
                <span
                  className={`w-14 shrink-0 text-sm tabular-nums ${date === today ? 'font-semibold' : ''} ${weekday === 'sun' ? 'text-red-800' : weekday === 'sat' ? 'text-blue-800' : 'text-neutral-950'}`}
                >
                  {Number(date.slice(8, 10))} ({WEEKDAY_LABELS[weekday]})
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <DayBookings items={items} date={date} />
                </div>
              </li>
            )
          })}
      </ol>
    </>
  )
}

function BookingsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const today = todayIn(browserTimeZone())
  const month = search.month ?? today.slice(0, 7)
  const settings = useQuery(calendarSettingsQuery).data ?? calendarSettingsSchema.parse({})
  const bookingForms = (useQuery(formsListQuery).data?.items ?? []).filter(
    (form) => form.kind === 'booking',
  )
  const params: BookingsListParams = {
    from: `${month}-01`,
    to: addDays(`${addMonths(month, 1)}-01`, -1),
    ...(search.form ? { formId: String(search.form) } : {}),
    ...(search.status ? { status: search.status } : {}),
  }
  const bookings = useQuery({ ...bookingsListQuery(params), placeholderData: keepPreviousData })
  const items = bookings.data?.items ?? []
  const confirm = useMutation({
    mutationFn: (item: BookingListItem) =>
      unwrap(
        api.bookings[':id'].$patch({
          param: { id: String(item.id) },
          json: { status: 'confirmed' },
        }),
      ),
    onSuccess: async ({ item }) => {
      notify(`予約 ${item.code} を確定しました。`)
      await queryClient.invalidateQueries({ queryKey: ['bookings'] })
    },
  })
  const csv = new URLSearchParams(params)
  const view = search.view ?? 'list'

  return (
    <div>
      <PageHeading
        title="予約"
        description="公開ページで受けた予約です。確認待ちの予約の確定や、取り消しができます。"
        actions={
          <>
            <a
              href={`/api/v1/bookings/export.csv?${csv.toString()}`}
              download
              className={buttonClass('secondary')}
            >
              CSV ダウンロード
            </a>
            <Link to="/bookings/staff" className={buttonClass('secondary')}>
              担当者
            </Link>
          </>
        }
      />

      {!settings.enabled && (
        <div className="mt-6">
          <Alert tone="info">
            カレンダーを使わない設定のため、いまは予約を受け付けていません。これまでの予約はここで見られます。
          </Alert>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-4">
        <nav
          aria-label="表示する月"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
        >
          <Link
            to="/bookings"
            search={{ ...search, month: addMonths(month, -1) }}
            className={linkClass}
          >
            ← 前の月
          </Link>
          <h2 className="text-lg font-semibold text-neutral-950" aria-live="polite">
            {formatMonth(month)}
          </h2>
          <Link
            to="/bookings"
            search={{ ...search, month: addMonths(month, 1) }}
            className={linkClass}
          >
            次の月 →
          </Link>
          {!today.startsWith(month) && (
            <Link to="/bookings" search={{ ...search, month: undefined }} className={linkClass}>
              今月
            </Link>
          )}
        </nav>
        {/* The view shown is plain text: the router would call both links current, since
            the list's query is part of the month view's. */}
        <nav aria-label="表示の形" className="flex">
          {(['list', 'calendar'] as const).map((shape, index) => {
            const label = shape === 'list' ? '一覧' : 'カレンダー'
            const look = `${tabClass} ${index > 0 ? '-ml-px' : ''}`
            return shape === view ? (
              <span key={shape} aria-current="page" className={`${look} ${currentTabClass}`}>
                {label}
              </span>
            ) : (
              <Link
                key={shape}
                to="/bookings"
                search={{ ...search, view: shape === 'calendar' ? 'calendar' : undefined }}
                className={`${look} border-neutral-300 bg-white text-neutral-800 hover:border-neutral-950`}
              >
                {label}
              </Link>
            )
          })}
        </nav>
        <label className="w-full text-sm font-medium text-neutral-800 sm:w-auto">
          予約フォーム
          <select
            className={`${inputClass} sm:w-56`}
            value={search.form ?? ''}
            onChange={(event) =>
              void navigate({
                search: {
                  ...search,
                  form: event.target.value ? Number(event.target.value) : undefined,
                },
              })
            }
          >
            <option value="">すべて</option>
            {bookingForms.map((form) => (
              <option key={form.id} value={form.id}>
                {form.name}
              </option>
            ))}
          </select>
        </label>
        <label className="w-full text-sm font-medium text-neutral-800 sm:w-auto">
          状態
          <select
            className={`${inputClass} sm:w-40`}
            value={search.status ?? ''}
            onChange={(event) =>
              void navigate({
                search: {
                  ...search,
                  status: BOOKING_STATUSES.find((status) => status === event.target.value),
                },
              })
            }
          >
            <option value="">すべて</option>
            {BOOKING_STATUSES.map((status) => (
              <option key={status} value={status}>
                {BOOKING_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {confirm.error && (
        <div className="mt-6">
          <Alert tone="error">{errorMessage(confirm.error, '確定できませんでした')}</Alert>
        </div>
      )}
      {bookings.data?.truncated && (
        <div className="mt-6">
          <Alert tone="info">
            {BOOKING_LIST_MAX} 件までを表示しています。フォームや状態で絞り込むか、CSV
            をダウンロードしてください。
          </Alert>
        </div>
      )}

      <div
        className={`mt-6 transition-opacity ${bookings.isPlaceholderData ? 'opacity-60' : ''}`}
        aria-busy={bookings.isFetching}
      >
        {bookings.error ? (
          <Alert tone="error">{errorMessage(bookings.error, '予約を読み込めませんでした')}</Alert>
        ) : view === 'calendar' ? (
          <MonthView
            month={month}
            today={today}
            weekStartsOn={settings.weekStartsOn}
            items={items}
          />
        ) : bookings.data && items.length === 0 ? (
          <EmptyState>この月の予約はありません。</EmptyState>
        ) : (
          <BookingsTable
            items={items}
            confirming={confirm.isPending ? (confirm.variables?.id ?? null) : null}
            onConfirm={(item) => confirm.mutate(item)}
          />
        )}
      </div>
    </div>
  )
}
