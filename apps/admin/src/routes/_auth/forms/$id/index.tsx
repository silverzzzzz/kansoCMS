import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { api } from '../../../../api/client.ts'
import { errorMessage } from '../../../../api/errors.ts'
import { formQuery, formsListQuery } from '../../../../api/queries.ts'
import { unwrap } from '../../../../api/request.ts'
import { ConfirmDialog } from '../../../../components/ConfirmDialog.tsx'
import { useCreatedNotice } from '../../../../components/editing/created-notice.ts'
import { FormEditor } from '../../../../components/forms/FormEditor.tsx'
import { MoreActions } from '../../../../components/MoreActions.tsx'
import { PageHeading } from '../../../../components/PageHeading.tsx'
import { NotFoundPanel } from '../../../../components/RouteStatus.tsx'
import { Alert } from '../../../../components/ui.tsx'
import { notify } from '../../../../lib/notices.ts'
import { loadRecord, recordId } from '../../../../lib/route-records.ts'

export const Route = createFileRoute('/_auth/forms/$id/')({
  remountDeps: ({ params }) => params.id,
  loader: async ({ context, params }) => {
    const id = recordId(params.id, 'form')
    await Promise.all([
      loadRecord('form', () => context.queryClient.ensureQueryData(formQuery(id))),
      context.queryClient.ensureQueryData(formsListQuery),
    ])
  },
  component: EditFormPage,
  notFoundComponent: NotFoundPanel,
})

function EditFormPage() {
  const { id: idParam } = Route.useParams()
  const id = Number(idParam)
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/forms/$id/' })
  const form = useQuery(formQuery(id))
  const forms = useQuery(formsListQuery)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const initialSaved = useCreatedNotice('forms', Number(id))
  const remove = useMutation({
    mutationFn: () => unwrap(api.forms[':id'].$delete({ param: { id: String(id) } })),
    onSuccess: async () => {
      notify('フォームを削除しました。')
      await queryClient.invalidateQueries({ queryKey: ['forms'] })
      await navigate({ to: '/forms', ignoreBlocker: true })
    },
  })
  const item = form.data?.item

  if (!item) return <p>読み込み中…</p>
  return (
    <div>
      <PageHeading
        title="フォームを編集"
        actions={
          <>
            <Link
              to="/forms/$id/submissions"
              params={{ id: String(id) }}
              className="border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800 hover:border-neutral-950"
            >
              送信一覧
            </Link>
            <MoreActions
              label="その他の操作"
              actions={[{ label: 'フォームを削除', run: () => setConfirmOpen(true) }]}
            />
          </>
        }
      />
      {remove.error && (
        <div className="mt-6">
          <Alert tone="error">{errorMessage(remove.error, '削除できませんでした')}</Alert>
        </div>
      )}
      <FormEditor
        initial={item}
        turnstileAvailable={forms.data?.turnstileAvailable ?? false}
        initialSaved={initialSaved}
        onSubmit={async (input) => {
          await unwrap(api.forms[':id'].$patch({ param: { id: idParam }, json: input }))
          await queryClient.invalidateQueries({ queryKey: ['forms'] })
        }}
      />
      <ConfirmDialog
        open={confirmOpen}
        title="フォームを削除"
        description="このフォームを削除します。受信した送信もすべて削除されます。"
        pending={remove.isPending}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => remove.mutate()}
      />
    </div>
  )
}
