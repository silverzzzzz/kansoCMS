import { submissionValueText } from '@kanso/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { api } from '../../../api/client.ts'
import { errorMessage } from '../../../api/errors.ts'
import { bookingQuery } from '../../../api/queries.ts'
import { unwrap } from '../../../api/request.ts'
import { BookingStatusBadge, bookingWhen } from '../../../components/bookings/labels.tsx'
import { PageHeading } from '../../../components/PageHeading.tsx'
import { NotFoundPanel } from '../../../components/RouteStatus.tsx'
import { Alert, Button } from '../../../components/ui.tsx'
import { askConfirm } from '../../../lib/confirm.ts'
import { formatDateTime } from '../../../lib/datetime.ts'
import { notify } from '../../../lib/notices.ts'
import { loadRecord, recordId } from '../../../lib/route-records.ts'

export const Route = createFileRoute('/_auth/bookings/$id')({
  loader: async ({ context, params }) => {
    const id = recordId(params.id, 'booking')
    await loadRecord('booking', () => context.queryClient.ensureQueryData(bookingQuery(id)))
  },
  component: BookingPage,
  notFoundComponent: NotFoundPanel,
})

const words = { yes: 'はい', no: 'いいえ', separator: '、' }
const linkClass = 'underline underline-offset-4 hover:text-neutral-950'

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm text-neutral-600">{term}</dt>
      <dd className="text-sm break-words whitespace-pre-wrap text-neutral-950">{children}</dd>
    </div>
  )
}

function BookingPage() {
  const { id: idParam } = Route.useParams()
  const id = Number(idParam)
  const queryClient = useQueryClient()
  const { data: item } = useQuery(bookingQuery(id))
  const change = useMutation({
    mutationFn: (status: 'confirmed' | 'cancelled') =>
      unwrap(api.bookings[':id'].$patch({ param: { id: idParam }, json: { status } })),
    onSuccess: async (data, status) => {
      queryClient.setQueryData(bookingQuery(id).queryKey, data.item)
      notify(status === 'confirmed' ? '予約を確定しました。' : '予約を取り消しました。')
      await queryClient.invalidateQueries({ queryKey: ['bookings', 'list'] })
    },
  })
  if (!item) return null

  return (
    <div>
      <PageHeading
        title={`予約 ${item.code}`}
        eyebrow={
          <Link to="/bookings" className="underline underline-offset-4">
            ← 予約
          </Link>
        }
        actions={
          <>
            {item.status === 'pending' && (
              <Button
                type="button"
                disabled={change.isPending}
                onClick={() => change.mutate('confirmed')}
              >
                確定する
              </Button>
            )}
            {item.status !== 'cancelled' && (
              <Button
                type="button"
                variant="secondary"
                disabled={change.isPending}
                onClick={async () => {
                  const confirmed = await askConfirm({
                    title: '予約を取り消す',
                    description: `${bookingWhen(item)} の予約 ${item.code} を取り消します。枠は空き、ほかのお客さんが予約できるようになります。取り消した予約は元に戻せません。お客さんへの連絡は、必要ならお店から行ってください。`,
                    confirmLabel: '取り消す',
                  })
                  if (confirmed) change.mutate('cancelled')
                }}
              >
                予約を取り消す
              </Button>
            )}
          </>
        }
      />
      {change.error && (
        <div className="mt-6">
          <Alert tone="error">{errorMessage(change.error, '変更できませんでした')}</Alert>
        </div>
      )}

      <section aria-labelledby="booking-what" className="mt-6 border border-neutral-200 bg-white">
        <h2 id="booking-what" className="border-b border-neutral-200 px-5 py-3 font-semibold">
          予約の内容
        </h2>
        <dl className="divide-y divide-neutral-200">
          <Row term="状態">
            <BookingStatusBadge status={item.status} />
          </Row>
          <Row term="日時">{bookingWhen(item)}</Row>
          <Row term="予約フォーム">
            <Link to="/forms/$id" params={{ id: String(item.formId) }} className={linkClass}>
              {item.formName}
            </Link>
          </Row>
          {item.staffName && <Row term="担当者">{item.staffName}</Row>}
          {item.calendarEntryId !== null && (
            <Row term="予定">
              <Link
                to="/calendar/$id"
                params={{ id: String(item.calendarEntryId) }}
                className={linkClass}
              >
                {item.eventTitle ?? `予定 #${item.calendarEntryId}`}
              </Link>
            </Row>
          )}
          <Row term="数">{item.quantity}</Row>
          <Row term="申し込み">{formatDateTime(item.createdAt)}</Row>
          {item.cancelledAt && <Row term="取り消し">{formatDateTime(item.cancelledAt)}</Row>}
        </dl>
      </section>

      <section
        aria-labelledby="booking-answers"
        className="mt-6 border border-neutral-200 bg-white"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-neutral-200 px-5 py-3">
          <h2 id="booking-answers" className="font-semibold">
            お客さんの入力
          </h2>
          {item.submissionId !== null && (
            <Link
              to="/forms/$id/submissions/$sid"
              params={{ id: String(item.formId), sid: String(item.submissionId) }}
              className={`text-sm ${linkClass}`}
            >
              送信として見る
            </Link>
          )}
        </div>
        {item.fields.length === 0 ? (
          <p className="px-5 py-4 text-sm text-neutral-600">入力はありません。</p>
        ) : (
          <dl className="divide-y divide-neutral-200">
            {item.fields.map((field) => (
              <Row key={field.name} term={field.label}>
                {submissionValueText(field, item.answers[field.name], words) || '—'}
              </Row>
            ))}
          </dl>
        )}
      </section>
    </div>
  )
}
