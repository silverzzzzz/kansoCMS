import type { RichTextDoc } from '@kanso/shared'
import { useEffect, useRef, useState } from 'react'
import { injectBase } from '../../lib/preview-html.ts'
import { Alert } from '../ui.tsx'

/** What the server renders: the unsaved title, body and page CSS. */
export type DraftPreviewInput = {
  title: string
  bodyJson: RichTextDoc
  customCss: string | null
}

/** One of the server's draft renderers and what to send it. */
export type DraftPreviewRequest = {
  url: '/preview/draft/page' | '/preview/draft/site'
  body: unknown
}

/** A page with its unsaved body and CSS (page CSS, HTML blocks). */
export function pagePreview(input: DraftPreviewInput): DraftPreviewRequest {
  return { url: '/preview/draft/page', body: input }
}

/** A page of the site with the unsaved カスタム head / body 末尾 (settings). */
export function sitePreview(input: {
  headHtml: string | null
  bodyEndHtml: string | null
  pageId: number | null
}): DraftPreviewRequest {
  return { url: '/preview/draft/site', body: input }
}

/** Marks the HTML block being edited, so the preview can open at it. */
export const PREVIEW_FOCUS_ATTRIBUTE = 'data-kanso-preview-focus'

const DELAY_MS = 400

/**
 * The page as it would look with the unsaved draft, rendered by the server
 * (`POST /preview/draft/page` or `/preview/draft/site`) and shown in a frame
 * that never runs script: the srcdoc frame shares the admin's origin. Updates
 * after a pause in typing and keeps its scroll position across updates.
 */
export function DraftPreview({
  request,
  narrow,
}: {
  request: DraftPreviewRequest
  narrow: boolean
}) {
  const { url } = request
  const json = JSON.stringify(request.body)
  const [html, setHtml] = useState('')
  const [error, setError] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const scroll = useRef(0)
  const first = useRef(true)
  /** Whether a rendered draft has been shown; until then there is no position to keep. */
  const shown = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(
      async () => {
        try {
          const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: json,
            signal: controller.signal,
          })
          if (response.status === 403) {
            setError('このプレビューは管理者だけが使えます。')
            return
          }
          if (!response.ok) throw new Error(String(response.status))
          const text = await response.text()
          if (controller.signal.aborted) return
          if (shown.current) scroll.current = frame.current?.contentWindow?.scrollY ?? 0
          setHtml(injectBase(text))
          setError(null)
        } catch {
          // An aborted request was superseded by a newer draft; only real failures surface.
          if (!controller.signal.aborted) setError('プレビューを取得できませんでした。')
        }
      },
      first.current ? 0 : DELAY_MS,
    )
    first.current = false
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [url, json])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="mb-2 text-xs text-neutral-600">
        保存前の内容で表示しています。プレビューの中ではスクリプトは動かず、埋め込みが出ないこともあります。
      </p>
      {error && (
        <div className="mb-2">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto border border-neutral-300 bg-neutral-100">
        {/* No allow-scripts: the srcdoc frame shares the admin origin, so it must never run script. */}
        <iframe
          ref={frame}
          title="プレビュー"
          sandbox="allow-same-origin"
          srcDoc={html}
          className={`block h-full bg-white ${narrow ? 'mx-auto w-[390px] max-w-full' : 'w-full'}`}
          onLoad={() => {
            const win = frame.current?.contentWindow
            const doc = frame.current?.contentDocument
            if (!win || !doc || !html) return
            if (shown.current) {
              win.scrollTo(0, scroll.current)
              return
            }
            shown.current = true
            // First view: open at the block being edited, if any.
            const marker = doc.querySelector(`[${PREVIEW_FOCUS_ATTRIBUTE}]`)
            const target = marker?.nextElementSibling ?? marker
            // Scroll the frame only; scrollIntoView would also move the admin around it.
            if (target) {
              const top = target.getBoundingClientRect().top + win.scrollY
              win.scrollTo(0, Math.max(0, top - win.innerHeight / 4))
            }
          }}
        />
      </div>
    </div>
  )
}
