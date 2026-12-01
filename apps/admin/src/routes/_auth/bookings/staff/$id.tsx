import { calendarSettingsSchema } from '@kanso/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { api } from '../../../../api/client.ts'
import { errorMessage } from '../../../../api/errors.ts'
import { calendarSettingsQuery, staffMemberQuery } from '../../../../api/queries.ts'
import { unwrap } from '../../../../api/request.ts'
import { StaffForm, staffDraftOf } from '../../../../components/bookings/StaffForm.tsx'
import { useCreatedNotice } from '../../../../components/editing/created-notice.ts'
import { MoreActions } from '../../../../components/MoreActions.tsx'
import { PageHeading } from '../../../../components/PageHeading.tsx'
import { NotFoundPanel } from '../../../../components/RouteStatus.tsx'
import { Alert } from '../../../../components/ui.tsx'
import { askConfirm } from '../../../../lib/confirm.ts'
import { notify } from '../../../../lib/notices.ts'
import { loadRecord, recordId } from '../../../../lib/route-records.ts'

export const Route = createFileRoute('/_auth/bookings/staff/$id')({
  remountDeps: ({ params }) => params.id,
  loader: async ({ context, params }) => {
    const id = recordId(params.id, 'staff')
    await Promise.all([
      loadRecord('staff', () => context.queryClient.ensureQueryData(staffMemberQuery(id))),
      context.queryClient.ensureQueryData(calendarSettingsQuery),
    ])
  },
  component: EditStaffPage,
  notFoundComponent: NotFoundPanel,
})

function EditStaffPage() {
  const { id: idParam } = Route.useParams()
  const id = Number(idParam)
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/bookings/staff/$id' })
  const { data: member } = useQuery(staffMemberQuery(id))
  const settings = useQuery(calendarSettingsQuery).data ?? calendarSettingsSchema.parse({})
  const initialSaved = useCreatedNotice('staff', id)
  const remove = useMutation({
    mutationFn: () => unwrap(api.staff[':id'].$delete({ param: { id: idParam } })),
    onSuccess: async () => {
      notify('担当者を削除しました。')
      await queryClient.invalidateQueries({ queryKey: ['staff'] })
      await navigate({ to: '/bookings/staff', ignoreBlocker: true })
    },
  })
  if (!member) return null

  return (
    <div>
      <PageHeading
        title={member.name}
        eyebrow={
          <Link to="/bookings/staff" className="underline underline-offset-4">
            ← 担当者
          </Link>
        }
        actions={
          <MoreActions
            label="その他の操作"
            actions={[
              {
                label: '担当者を削除',
                run: async () => {
                  const confirmed = await askConfirm({
                    title: '担当者を削除',
                    description: `「${member.name}」を削除します。入っている予約は残りますが、担当者の名前は表示されなくなります。予約を止めるだけなら、「予約を受け付ける」を外してください。`,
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
      <StaffForm
        initialSaved={initialSaved}
        initial={staffDraftOf(member, settings.hours)}
        onSave={async (input) => {
          const { item } = await unwrap(
            api.staff[':id'].$put({ param: { id: idParam }, json: input }),
          )
          queryClient.setQueryData(staffMemberQuery(id).queryKey, item)
          await queryClient.invalidateQueries({ queryKey: ['staff', 'list'] })
        }}
      />
    </div>
  )
}
