import { useSyncExternalStore } from 'react'

/** A question for the in-page confirmation dialog (ConfirmHost), answered with a promise. */
export type ConfirmRequest = {
  title: string
  description: string
  confirmLabel: string
  resolve: (confirmed: boolean) => void
}

let current: ConfirmRequest | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Ask in the admin's own dialog instead of window.confirm(). Resolves `true`
 * when the user confirms; a second question cancels the first.
 */
export function askConfirm(request: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  current?.resolve(false)
  return new Promise((resolve) => {
    const entry: ConfirmRequest = {
      ...request,
      resolve: (confirmed) => {
        if (current === entry) {
          current = null
          emit()
        }
        resolve(confirmed)
      },
    }
    current = entry
    emit()
  })
}

export function useConfirmRequest(): ConfirmRequest | null {
  return useSyncExternalStore(subscribe, () => current)
}
