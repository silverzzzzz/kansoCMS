import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { errorMessage } from '../../../../api/errors.ts'
import { staffListQuery } from '../../../../api/queries.ts'
import { PageHeading } from '../../../../components/PageHeading.tsx'
import { Alert, buttonClass, EmptyState } from '../../../../components/ui.tsx'

export const Route = createFileRoute('/_auth/bookings/staff/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(staffListQuery),
  component: StaffPage,
})

function StaffPage() {
  const staff = useQuery(staffListQuery)

  return (
    <div>
      <PageHeading
        title="担当者"
        eyebrow={
          <Link to="/bookings" className="underline underline-offset-4">
            ← 予約
          </Link>
        }
        description="時間枠の予約で、お客さんに選んでもらう担当者です。担当者ごとに、同じ時間に 1 件ずつ予約を受けます。どのフォームで選べるかは、フォームの予約の設定で決めます。"
        actions={
          <Link to="/bookings/staff/new" className={buttonClass()}>
            担当者を追加
          </Link>
        }
      />
      {staff.error && (
        <div className="mt-6">
          <Alert tone="error">{errorMessage(staff.error, '読み込めませんでした')}</Alert>
        </div>
      )}
      <div className="mt-6">
        {staff.data?.length === 0 ? (
          <EmptyState>担当者はまだいません。</EmptyState>
        ) : (
          <div className="overflow-x-auto border border-neutral-200 bg-white">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-4 py-3 font-medium">名前</th>
                  <th className="px-4 py-3 font-medium">受付</th>
                  <th className="px-4 py-3 font-medium">受けられる時間</th>
                  <th className="px-4 py-3 text-right font-medium">表示順</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {staff.data?.map((member) => (
                  <tr key={member.id}>
                    <td className="px-4 py-3">
                      <Link
                        to="/bookings/staff/$id"
                        params={{ id: String(member.id) }}
                        className="font-medium underline underline-offset-4"
                      >
                        {member.name}
                      </Link>
                    </td>
                    <td className={`px-4 py-3 ${member.active ? '' : 'text-neutral-600'}`}>
                      {member.active ? '受付中' : '停止中'}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {member.hours === null ? 'お店の営業時間' : '曜日ごとに決めた時間'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-neutral-600">
                      {member.sortOrder}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
