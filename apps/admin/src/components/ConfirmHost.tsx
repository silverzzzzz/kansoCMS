import { useConfirmRequest } from '../lib/confirm.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

/** Shows the question from askConfirm() in the same dialog the rest of the admin uses. */
export function ConfirmHost() {
  const request = useConfirmRequest()
  return (
    <ConfirmDialog
      open={request !== null}
      title={request?.title ?? ''}
      description={request?.description ?? ''}
      confirmLabel={request?.confirmLabel ?? 'OK'}
      onConfirm={() => request?.resolve(true)}
      onClose={() => request?.resolve(false)}
    />
  )
}
