import { dismissNotice, holdNotice, useNotices } from '../lib/notices.ts'

/**
 * Short notices after an action ("URL をコピーしました", "元に戻しました").
 * The region is always in the page so screen readers announce new notices.
 */
export function Toaster() {
  const notices = useNotices()
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end"
    >
      {notices.map((notice) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: hovering or focusing a notice only pauses its timer.
        <div
          key={notice.id}
          className={`admin-notice pointer-events-auto flex w-full max-w-md items-start gap-3 px-4 py-3 text-sm shadow-lg sm:w-auto ${notice.tone === 'error' ? 'bg-red-800 text-white' : 'bg-neutral-950 text-white'}`}
          onPointerEnter={() => holdNotice(notice.id, true)}
          onPointerLeave={() => holdNotice(notice.id, false)}
          onFocus={() => holdNotice(notice.id, true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) holdNotice(notice.id, false)
          }}
        >
          <p className="min-w-0 flex-1 leading-6 [word-break:auto-phrase]">{notice.message}</p>
          {notice.action && (
            <button
              type="button"
              className="shrink-0 font-semibold underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-white"
              onClick={() => {
                dismissNotice(notice.id)
                notice.action?.run()
              }}
            >
              {notice.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="通知を閉じる"
            className="-my-1 -mr-2 grid size-8 shrink-0 place-items-center text-neutral-300 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white"
            onClick={() => dismissNotice(notice.id)}
          >
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" fill="none" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  )
}
