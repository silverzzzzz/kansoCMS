import { useSyncExternalStore } from 'react'

/** A short message after an action, with an optional follow-up such as "元に戻す". */
export type Notice = {
  id: number
  message: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

const VISIBLE_MS = 5_000
const WITH_ACTION_MS = 8_000
const MAX_NOTICES = 3

let notices: Notice[] = []
let nextId = 1
const listeners = new Set<() => void>()
const timers = new Map<number, number>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function dismissNotice(id: number) {
  window.clearTimeout(timers.get(id))
  timers.delete(id)
  notices = notices.filter((notice) => notice.id !== id)
  emit()
}

/** Stop the timer while the pointer or focus is on the notice; restart it afterwards. */
export function holdNotice(id: number, held: boolean) {
  window.clearTimeout(timers.get(id))
  timers.delete(id)
  if (held) return
  const notice = notices.find((item) => item.id === id)
  if (notice) schedule(notice)
}

function schedule(notice: Notice) {
  timers.set(
    notice.id,
    window.setTimeout(() => dismissNotice(notice.id), notice.action ? WITH_ACTION_MS : VISIBLE_MS),
  )
}

export function notify(
  message: string,
  options: { action?: Notice['action']; tone?: Notice['tone'] } = {},
) {
  const notice: Notice = {
    id: nextId++,
    message,
    tone: options.tone ?? 'info',
    action: options.action,
  }
  const kept = notices.slice(-(MAX_NOTICES - 1))
  for (const dropped of notices.slice(0, notices.length - kept.length)) {
    window.clearTimeout(timers.get(dropped.id))
    timers.delete(dropped.id)
  }
  notices = [...kept, notice]
  schedule(notice)
  emit()
}

export function useNotices(): Notice[] {
  return useSyncExternalStore(subscribe, () => notices)
}
