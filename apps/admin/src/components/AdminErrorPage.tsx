import { useQueryErrorResetBoundary } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { isConnectionError } from '../api/errors.ts'
import { BrandLogo } from './BrandLogo.tsx'
import { Button } from './ui.tsx'

export function AdminErrorPage({ error }: { error: unknown }) {
  const router = useRouter()
  const { reset } = useQueryErrorResetBoundary()
  const pending = useRouterState({ select: (state) => state.status === 'pending' })
  const heading = useRef<HTMLHeadingElement>(null)
  const connectionFailed = isConnectionError(error)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  function retry() {
    reset()
    void router.invalidate()
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-100 px-5 py-12 text-neutral-950">
      <section className="w-full max-w-md border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <BrandLogo />
        <h1
          ref={heading}
          tabIndex={-1}
          className="mt-5 text-balance text-2xl font-semibold tracking-tight outline-none [word-break:auto-phrase]"
        >
          {connectionFailed ? 'サーバーに接続できません' : '画面を表示できませんでした'}
        </h1>
        <p className="mt-2 wrap-anywhere break-keep text-sm leading-6 text-neutral-600">
          {connectionFailed ? '接続状況を確認して、' : '少し時間をおいて、'}
          <wbr />
          もう一度お試しください。
        </p>
        <Button type="button" className="mt-6 w-full" disabled={pending} onClick={retry}>
          {pending ? '読み込み中…' : '再試行'}
        </Button>
      </section>
    </main>
  )
}
