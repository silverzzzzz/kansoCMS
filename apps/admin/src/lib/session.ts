import { useSyncExternalStore } from 'react'

/**
 * Whether the API has answered 401 since the last sign-in. The signed-in layout
 * shows a dialog to sign in again without leaving the screen; forms that failed
 * to save register a retry that runs once the session is back.
 */
let signedOut = false
const listeners = new Set<() => void>()
const retries = new Map<object, () => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function markSignedOut() {
  if (signedOut) return
  signedOut = true
  emit()
}

/** After any sign-in (login screen, link, setup): forget the old session's failures. */
export function clearSignedOut() {
  retries.clear()
  if (!signedOut) return
  signedOut = false
  emit()
}

export function useSignedOut(): boolean {
  return useSyncExternalStore(subscribe, () => signedOut)
}

/** Run `retry` after the user signs in again from the dialog. One retry per `key`. */
export function retryAfterSignIn(key: object, retry: () => void) {
  retries.set(key, retry)
}

/** The dialog's sign-in succeeded: close it and resume what the 401 interrupted. */
export function resumeAfterSignIn() {
  const pending = [...retries.values()]
  retries.clear()
  signedOut = false
  emit()
  for (const retry of pending) retry()
}
