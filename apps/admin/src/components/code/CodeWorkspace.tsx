import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CodeLanguage } from './CodeEditor.tsx'
import { CodeField } from './CodeField.tsx'
import { DraftPreview, type DraftPreviewRequest } from './DraftPreview.tsx'

/**
 * The large editor: code on one side, the page with the unsaved draft on the
 * other (one at a time on narrow screens). It edits the same value as the
 * field it was opened from, so closing keeps what was written; saving the
 * page publishes it. A portal keeps it out of the body editor's DOM when it
 * is opened from an HTML block.
 */
export function CodeWorkspace({
  title,
  label,
  language,
  value,
  onChange,
  readOnly = false,
  preview,
  previewControls,
  previewKey,
  note = '閉じても書いた内容は残ります。公開するには、ページを保存してください。',
  onClose,
}: {
  title: string
  label: string
  language: CodeLanguage
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  preview: DraftPreviewRequest | null
  /** Extra choices for the preview, such as which page to show, in the header. */
  previewControls?: ReactNode
  /** A new key starts the preview afresh (another page: no scroll position to keep). */
  previewKey?: string | number
  /** What closing keeps and how to publish, under the title. */
  note?: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [view, setView] = useState<'edit' | 'preview'>('edit')
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => {
      if (element?.open) element.close()
    }
  }, [])

  const pane = (which: 'edit' | 'preview') =>
    view === which ? 'flex min-h-0 flex-col' : 'hidden min-h-0 flex-col lg:flex'

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-neutral-50 p-0 text-neutral-950 backdrop:bg-black/35"
    >
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-200 bg-white px-4 py-2">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            <p className="text-xs text-neutral-600">{note}</p>
          </div>
          <fieldset className="flex lg:hidden">
            <legend className="sr-only">表示する画面</legend>
            {(['edit', 'preview'] as const).map((which) => (
              <button
                key={which}
                type="button"
                aria-pressed={view === which}
                onClick={() => setView(which)}
                className={`border border-neutral-300 px-3 py-1 text-sm ${
                  view === which ? 'bg-neutral-900 text-white' : 'bg-white'
                }`}
              >
                {which === 'edit' ? '編集' : 'プレビュー'}
              </button>
            ))}
          </fieldset>
          {preview && (
            <label className="hidden items-center gap-2 text-sm lg:flex">
              <input
                type="checkbox"
                checked={narrow}
                onChange={(event) => setNarrow(event.target.checked)}
              />
              スマートフォンの幅で見る
            </label>
          )}
          {previewControls}
          <button type="button" className="ml-auto text-sm underline" onClick={onClose}>
            閉じる
          </button>
        </header>
        <div className="grid min-h-0 flex-1 gap-4 p-4 lg:grid-cols-2">
          <section aria-label="編集" className={pane('edit')}>
            <CodeField
              label={label}
              language={language}
              value={value}
              onChange={onChange}
              readOnly={readOnly}
              size="full"
            />
          </section>
          <section aria-label="プレビュー" className={pane('preview')}>
            {preview ? (
              <DraftPreview key={previewKey} request={preview} narrow={narrow} />
            ) : (
              <p className="text-sm text-neutral-600">プレビューを用意できませんでした。</p>
            )}
          </section>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
