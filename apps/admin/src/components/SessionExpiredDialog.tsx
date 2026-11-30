import { ADMIN_PATH } from '@kanso/shared/admin-path'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { useEffect, useId, useRef } from 'react'
import { api } from '../api/client.ts'
import { meQueryOptions } from '../api/queries.ts'
import { unwrap } from '../api/request.ts'
import { getPasskey, passkeyErrorMessage, passkeysSupported } from '../lib/passkey.ts'
import { resumeAfterSignIn, useSignedOut } from '../lib/session.ts'
import { toAdminHref } from '../routing.ts'
import { Button, buttonClass } from './ui.tsx'

/**
 * Shown when the API answers 401 inside the signed-in layout. The screen and
 * its unsaved edits stay; signing in again with a passkey resumes an
 * interrupted save. It cannot be dismissed: without a session nothing works.
 */
export function SessionExpiredDialog({ userId }: { userId: number }) {
  const signedOut = useSignedOut()
  const queryClient = useQueryClient()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const location = useLocation()
  const supported = passkeysSupported()

  const signIn = useMutation({
    mutationFn: async () => {
      const { options } = await unwrap(api.auth.passkey.options.$post())
      const credential = await getPasskey(options)
      return unwrap(api.auth.passkey.$post({ json: { credential } }))
    },
    onSuccess: async (data) => {
      // Another account's passkey: nothing on this screen belongs to that user.
      if (data.user.id !== userId) {
        window.location.assign(`${ADMIN_PATH}/`)
        return
      }
      queryClient.setQueryData(meQueryOptions.queryKey, data.user)
      resumeAfterSignIn()
      await queryClient.invalidateQueries({ refetchType: 'active' })
    },
  })

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (signedOut && !dialog.open) {
      signIn.reset()
      dialog.showModal()
    }
    if (!signedOut && dialog.open) dialog.close()
  }, [signedOut, signIn.reset])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
      className="m-auto w-[min(28rem,calc(100%-2rem))] border border-neutral-300 bg-white p-0 text-neutral-950 backdrop:bg-black/35"
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">
          ログインの有効期限が切れました
        </h2>
        <p className="mt-3 text-sm leading-6 text-neutral-600 [word-break:auto-phrase]">
          入力中の内容は、この画面にそのまま残っています。ログインし直すと続きから作業でき、保存の途中だった場合は保存し直します。
        </p>
        {signIn.error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {passkeyErrorMessage(signIn.error)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Link
            to="/login"
            search={{ redirect: toAdminHref(location.href) }}
            className={buttonClass('secondary')}
          >
            ログイン画面へ
          </Link>
          {supported && (
            <Button type="button" disabled={signIn.isPending} onClick={() => signIn.mutate()}>
              {signIn.isPending ? '確認中…' : 'パスキーでログイン'}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  )
}
