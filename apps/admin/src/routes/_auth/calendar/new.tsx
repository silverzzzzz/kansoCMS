import { isCalendarDate, todayIn } from '@kanso/shared'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { api } from '../../../api/client.ts'
import { unwrap } from '../../../api/request.ts'
import { CalendarEntryForm, emptyEntry } from '../../../components/calendar/CalendarEntryForm.tsx'
import { browserTimeZone } from '../../../components/calendar/labels.ts'
import { PageHeading } from '../../../components/PageHeading.tsx'
import { notify } from '../../../lib/notices.ts'

type NewEntrySearch = { date?: string }

export const Route = createFileRoute('/_auth/calendar/new')({
  validateSearch: (search: Record<string, unknown>): NewEntrySearch => ({
    date: typeof search.date === 'string' && isCalendarDate(search.date) ? search.date : undefined,
  }),
  component: NewEntryPage,
})

function NewEntryPage() {
  const { date } = Route.useSearch()
  const navigate = useNavigate({ from: '/calendar/new' })
  const queryClient = useQueryClient()
  const start = date ?? todayIn(browserTimeZone())
  return (
    <div>
      <PageHeading
        title="予定を追加"
        eyebrow={
          <Link
            to="/calendar"
            search={{ month: start.slice(0, 7) }}
            className="underline underline-offset-4"
          >
            ← カレンダー
          </Link>
        }
      />
      <CalendarEntryForm
        key={start}
        isNew
        initial={emptyEntry(start)}
        onSave={async (input) => {
          const { item } = await unwrap(api.calendar.entries.$post({ json: input }))
          await queryClient.invalidateQueries({ queryKey: ['calendar'] })
          notify('カレンダーに追加しました。')
          return () => navigate({ to: '/calendar', search: { month: item.startDate.slice(0, 7) } })
        }}
      />
    </div>
  )
}
