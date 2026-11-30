import { useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

/** Show progress only when a load is slow enough to notice; fast screens stay calm. */
const DELAY_MS = 200

/**
 * True while the router is loading the next screen (or new search results)
 * for longer than a moment. The previous screen stays until then, so the
 * layout dims it and shows a bar under the header.
 */
export function useNavigationBusy(): boolean {
  const loading = useRouterState({ select: (state) => state.status === 'pending' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!loading) {
      setBusy(false)
      return
    }
    const timer = window.setTimeout(() => setBusy(true), DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [loading])
  return busy
}

export function NavigationProgress({ busy }: { busy: boolean }) {
  return (
    <>
      {busy && <div role="progressbar" aria-label="読み込み中" className="admin-progress" />}
      <p role="status" className="sr-only">
        {busy ? '読み込み中…' : ''}
      </p>
    </>
  )
}
