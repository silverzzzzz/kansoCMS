import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import type { CodeLanguage } from './CodeEditor.tsx'

// CodeMirror and the checks load only when a code field is shown.
const CodeEditor = lazy(() => import('./CodeEditor.tsx'))

/** Shown under every inline code field: Tab indents, so say how to move on. */
const KEYBOARD_HINT = 'Tab キーで字下げします。次の項目へは Esc のあと Tab で移れます。'

/**
 * Whether the element has come near the screen. Until then a code field that
 * is always on its page (the settings) does not load the editor, so opening
 * that page costs nothing extra unless the field is scrolled to.
 */
function useNearScreen(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(!enabled)
  useEffect(() => {
    if (near) return
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true)
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])
  return [ref, near] as const
}

/**
 * A labelled code field (page CSS, HTML blocks, the site's extra head and body
 * code). The label names the editor through aria-labelledby: a <label> cannot
 * point at an editable region.
 */
export function CodeField({
  label,
  hint,
  error,
  language,
  value,
  onChange,
  readOnly = false,
  size = 'inline',
  onExpand,
  loadWhenNear = false,
}: {
  label: string
  hint?: string
  error?: string
  language: CodeLanguage
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  size?: 'inline' | 'full'
  /** Opens the large editor with the preview; offered as a button next to the label. */
  onExpand?: () => void
  /** Load the editor only when the field comes near the screen (fields always on a page). */
  loadWhenNear?: boolean
}) {
  const id = useId()
  const [place, near] = useNearScreen(loadWhenNear)
  const loading = (
    <p className="mt-1 border border-neutral-300 bg-white p-3 text-xs font-normal text-neutral-600">
      エディターを読み込んでいます…
    </p>
  )
  const describedBy = [
    hint && `${id}-hint`,
    !readOnly && size === 'inline' && `${id}-keys`,
    error && `${id}-error`,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div
      className={`min-w-0 text-sm font-medium text-neutral-800 ${
        size === 'full' ? 'flex h-full min-h-0 flex-col' : ''
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span id={`${id}-label`}>{label}</span>
        {onExpand && (
          <button type="button" className="text-xs underline" onClick={onExpand}>
            広げて編集・プレビュー
          </button>
        )}
      </div>
      <div ref={place} className={size === 'full' ? 'min-h-0 flex-1' : undefined}>
        {near ? (
          <Suspense fallback={loading}>
            <CodeEditor
              language={language}
              value={value}
              onChange={onChange}
              readOnly={readOnly}
              labelledBy={`${id}-label`}
              describedBy={describedBy || undefined}
              size={size}
            />
          </Suspense>
        ) : (
          loading
        )}
      </div>
      {hint && (
        <span
          id={`${id}-hint`}
          className="mt-1 block text-xs font-normal leading-5 text-neutral-600"
        >
          {hint}
        </span>
      )}
      {!readOnly && size === 'inline' && (
        <span
          id={`${id}-keys`}
          className="mt-1 block text-xs font-normal leading-5 text-neutral-600"
        >
          {KEYBOARD_HINT}
        </span>
      )}
      {error && (
        <span
          id={`${id}-error`}
          role="alert"
          className="mt-1 block text-xs font-normal text-red-700"
        >
          {error}
        </span>
      )}
    </div>
  )
}
