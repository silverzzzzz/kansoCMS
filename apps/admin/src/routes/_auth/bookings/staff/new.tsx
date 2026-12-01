import { calendarSettingsSchema } from '@kanso/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { api } from '../../../../api/client.ts'
import { calendarSettingsQuery, staffListQuery } from '../../../../api/queries.ts'
import { unwrap } from '../../../../api/request.ts'
import { emptyStaff, StaffForm } from '../../../../components/bookings/StaffForm.tsx'
import { markCreated } from '../../../../components/editing/created-notice.ts'
import { PageHeading } from '../../../../components/PageHeading.tsx'

export const Route = createFileRoute('/_auth/bookings/staff/new')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(calendarSettingsQuery),
      context.queryClient.ensureQueryData(staffListQuery),
    ]),
  component: NewStaffPage,
})

function NewStaffPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/bookings/staff/new' })
  const settings = useQuery(calendarSettingsQuery).data ?? calendarSettingsSchema.parse({})
  const staff = useQuery(staffListQuery).data ?? []
  // After everyone already listed, in steps of 10.
  const nextOrder =
    Math.ceil((Math.max(0, ...staff.map((member) => member.sortOrder)) + 1) / 10) * 10
  return (
    <div>
      <PageHeading
        title="担当者を追加"
        eyebrow={
          <Link to="/bookings/staff" className="underline underline-offset-4">
            ← 担当者
          </Link>
        }
      />
      <StaffForm
        isNew
        initial={emptyStaff(settings.hours, staff.length === 0 ? 0 : nextOrder)}
        onSave={async (input) => {
          const { item } = await unwrap(api.staff.$post({ json: input }))
          await queryClient.invalidateQueries({ queryKey: ['staff'] })
          markCreated(queryClient, 'staff', item.id)
          return () =>
            navigate({ to: '/bookings/staff/$id', params: { id: String(item.id) }, replace: true })
        }}
      />
    </div>
  )
}
