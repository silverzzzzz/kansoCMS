import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { api } from '../../../api/client.ts'
import { errorMessage } from '../../../api/errors.ts'
import { calendarEntryQuery } from '../../../api/queries.ts'
import { unwrap } from '../../../api/request.ts'
import { CalendarEntryForm, draftOf } from '../../../components/calendar/CalendarEntryForm.tsx'
import { KIND_LABELS } from '../../../components/calendar/labels.ts'
import { MoreActions } from '../../../components/MoreActions.tsx'
import { PageHeading } from '../../../components/PageHeading.tsx'
import { NotFoundPanel } from '../../../components/RouteStatus.tsx'
import { Alert } from '../../../components/ui.tsx'
import { askConfirm } from '../../../lib/confirm.ts'
import { notify } from '../../../lib/notices.ts'
import { loadRecord, recordId } from '../../../lib/route-records.ts'

export const Route = createFileRoute('/_auth/calendar/$id')({
  remountDeps: ({ params }) => params.id,
  loader: ({ context, params }) => {
    const id = recordId(params.id, 'calendarEntry')
    return loadRecord('calendarEntry', () =>
      context.queryClient.ensureQueryData(calendarEntryQuery(id)),
    )
  },
  component: EditEntryPage,
  notFoundComponent: NotFoundPanel,
})

function EditEntryPage() {
  const { id: idParam } = Route.useParams()
  const id = Number(idParam)
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/calendar/$id' })
  const { data: entry } = useQuery(calendarEntryQuery(id))
  const remove = useMutation({
    mutationFn: () => unwrap(api.calendar.entries[':id'].$delete({ param: { id: idParam } })),
    onSuccess: async () => {
      notify('カレンダーから削除しました。')
      await queryClient.invalidateQueries({ queryKey: ['calendar'] })
      await navigate({
        to: '/calendar',
        search: { month: entry?.startDate.slice(0, 7) },
        ignoreBlocker: true,
      })
    },
  })
  if (!entry) return null
  const what = KIND_LABELS[entry.kind]

  return (
    <div>
      <PageHeading
        title={entry.title || what}
        eyebrow={
          <Link
            to="/calendar"
            search={{ month: entry.startDate.slice(0, 7) }}
            className="underline underline-offset-4"
          >
            ← カレンダー
          </Link>
        }
        actions={
          <MoreActions
            label="その他の操作"
            actions={[
              {
                label: `${what}を削除`,
                run: async () => {
                  const confirmed = await askConfirm({
                    title: `${what}を削除`,
                    description: `「${entry.title || what}」をカレンダーから削除します。元に戻せません。`,
                    confirmLabel: '削除する',
                  })
                  if (confirmed) remove.mutate()
                },
              },
            ]}
          />
        }
      />
      {remove.error && (
        <div className="mt-6">
          <Alert tone="error">{errorMessage(remove.error, '削除できませんでした')}</Alert>
        </div>
      )}
      <CalendarEntryForm
        initial={draftOf(entry)}
        onSave={async (input) => {
          const { item } = await unwrap(
            api.calendar.entries[':id'].$put({ param: { id: idParam }, json: input }),
          )
          queryClient.setQueryData(calendarEntryQuery(id).queryKey, item)
          await queryClient.invalidateQueries({ queryKey: ['calendar', 'entries'] })
        }}
      />
    </div>
  )
}
