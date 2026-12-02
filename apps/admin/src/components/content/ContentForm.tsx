import type { ContentStatus } from '@kanso/shared'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { docToText, suggestAi } from '../../lib/ai.ts'
import { type ContentFormValue, contentErrors, titleSlug } from '../../lib/content-values.ts'
import { SaveBar } from '../editing/SaveBar.tsx'
import type { EditorSave } from '../editing/useEditorSave.ts'
import { DraftContext } from '../editor/draft-context.ts'
import { Editor } from '../editor/Editor.tsx'
import { SelectField, SlugField, TextareaField, TextField } from '../fields.tsx'
import { MediaField } from '../media/MediaField.tsx'
import { inputClass } from '../ui.tsx'
import { AiSuggestButton } from './AiSuggestButton.tsx'
import { SeoPanel } from './SeoPanel.tsx'
import { isStaleError, StaleSaveNotice } from './StaleSaveNotice.tsx'

export type { ContentFormValue } from '../../lib/content-values.ts'

const savedTime = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** Say what saving will do: keep a draft, publish, schedule or update the public page. */
function saveLabel(value: ContentFormValue, savedStatus: string | undefined): string {
  if (value.status !== 'published') {
    return savedStatus === 'published' ? '下書きに戻して保存' : '下書きを保存'
  }
  const at = value.publishedAt ? new Date(value.publishedAt).getTime() : Number.NaN
  if (at > Date.now()) return '公開を予約'
  return savedStatus === 'published' ? '更新する' : '公開する'
}

export function ContentForm({
  kind,
  value,
  onChange,
  save,
  editorKey,
  onUploadingChange,
  onInvalidChange,
  publicPath,
  onReload,
  children,
  creating,
  saved,
  customCss = null,
}: {
  kind: 'page' | 'post'
  value: ContentFormValue
  onChange: (patch: Partial<ContentFormValue>) => void
  save: EditorSave
  editorKey: number
  onUploadingChange: (uploading: boolean) => void
  onInvalidChange: (invalid: boolean) => void
  publicPath: string
  onReload?: () => Promise<void>
  creating: boolean
  /** The stored state and last save, for the save button's wording. */
  saved?: { status: string; updatedAt: string }
  /** The page's unsaved CSS, for previews opened from blocks in the body. */
  customCss?: string | null
  children: ReactNode
}) {
  const draft = useMemo(() => ({ title: value.title, customCss }), [value.title, customCss])
  const [fallbackSlug] = useState(() => `${kind}-${crypto.randomUUID().slice(0, 8)}`)
  const [reloadError, setReloadError] = useState(false)
  const [reloading, setReloading] = useState(false)
  const titleInput = useRef<HTMLTextAreaElement>(null)
  // Grow with the text, so a long title is never cut off.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again whenever the title text changes.
  useLayoutEffect(() => {
    const input = titleInput.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${input.scrollHeight + 2}px`
  }, [value.title])
  const bodyField = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (creating) titleInput.current?.focus({ preventScroll: true })
  }, [creating])
  const errors = contentErrors(save.error)
  const bodyText = docToText(value.bodyJson)
  const seoError =
    errors.seoTitle || errors.seoDescription || errors.ogMediaId || errors.canonicalUrl
  const firstError = Object.values(errors)[0]
  let summary: ReactNode
  if (isStaleError(save.error) && onReload) {
    summary = (
      <StaleSaveNotice
        what={kind === 'page' ? '固定ページ' : '投稿'}
        pending={save.pending || reloading}
        reloadError={reloadError}
        onReload={async () => {
          setReloadError(false)
          setReloading(true)
          try {
            await onReload()
            save.discard()
          } catch {
            setReloadError(true)
          } finally {
            setReloading(false)
          }
        }}
        onOverwrite={() => void save.submit(true)}
      />
    )
  } else if (firstError) summary = firstError

  return (
    <form
      className="mt-4 space-y-5"
      ref={save.formRef}
      inert={reloading}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void save.submit()
      }}
    >
      <SaveBar
        save={save}
        error={summary}
        label={saveLabel(value, saved?.status)}
        idle={
          saved
            ? `保存済み (${savedTime.format(new Date(saved.updatedAt))})`
            : 'まだ保存していません'
        }
      />
      <div
        className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,32%)] lg:grid-cols-[minmax(0,1fr)_16rem]"
        inert={creating && save.pending}
      >
        <div className="min-w-0 space-y-5">
          <TextareaField
            ref={titleInput}
            label="タイトル"
            name="title"
            rows={1}
            className={`${inputClass} resize-none overflow-hidden text-lg font-semibold leading-snug sm:text-lg`}
            error={errors.title}
            value={value.title}
            required
            maxLength={200}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229)
                return
              event.preventDefault()
              bodyField.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus()
            }}
            onChange={(event) => {
              const title = event.target.value
              const fallback = new RegExp(`^${kind}-[a-f0-9]{8}$`).test(value.slug)
                ? value.slug
                : fallbackSlug
              onChange({ title, slug: value.manualSlug ? value.slug : titleSlug(title, fallback) })
            }}
          />
          <div ref={bodyField}>
            <p className="mb-2 text-sm font-medium text-neutral-800">本文</p>
            <DraftContext.Provider value={draft}>
              <Editor
                key={editorKey}
                content={value.bodyJson}
                onChange={(bodyJson) => onChange({ bodyJson })}
                onUploadingChange={onUploadingChange}
                onInvalidChange={onInvalidChange}
              />
            </DraftContext.Provider>
            {errors.bodyJson && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {errors.bodyJson}
              </p>
            )}
          </div>
          <div>
            <TextareaField
              label="抜粋"
              name="excerpt"
              error={errors.excerpt}
              hint="空の場合は公開時に本文から自動生成されます。"
              rows={4}
              maxLength={500}
              showCount
              value={value.excerpt}
              onChange={(event) => onChange({ excerpt: event.target.value })}
            />
            <AiSuggestButton
              request={() => suggestAi('excerpt', bodyText)}
              disabled={!bodyText}
              onResult={(excerpt) => onChange({ excerpt })}
            />
          </div>
        </div>
        <aside aria-label="公開と表示の設定" className="min-w-0 space-y-4">
          <section className="space-y-4 border border-neutral-200 bg-white p-4">
            <h2 className="text-sm font-semibold">公開設定</h2>
            <SlugField
              label="スラッグ"
              name="slug"
              error={errors.slug}
              required
              value={value.slug}
              onChange={(event) => onChange({ slug: event.target.value, manualSlug: true })}
            />
            <SelectField
              label="状態"
              name="status"
              error={errors.status}
              value={value.status}
              onChange={(event) => onChange({ status: event.target.value as ContentStatus })}
            >
              <option value="draft">下書き</option>
              <option value="published">公開</option>
            </SelectField>
            <TextField
              label="公開日時"
              name="publishedAt"
              type="datetime-local"
              error={errors.publishedAt}
              hint="空のまま公開すると保存時刻が入ります。未来の日時で予約公開できます。"
              value={value.publishedAt}
              onChange={(event) => onChange({ publishedAt: event.target.value })}
            />
          </section>
          {children}
          <details
            className="border border-neutral-200 bg-white p-4"
            open={seoError ? true : undefined}
          >
            <summary className="cursor-pointer text-sm font-semibold">SEO 設定</summary>
            <div className="mt-4 space-y-4">
              <TextField
                label="SEO タイトル"
                name="seoTitle"
                error={errors.seoTitle}
                maxLength={120}
                showCount
                value={value.seoTitle}
                onChange={(event) => onChange({ seoTitle: event.target.value })}
              />
              <TextField
                label="canonical URL"
                name="canonicalUrl"
                type="url"
                error={errors.canonicalUrl}
                value={value.canonicalUrl}
                onChange={(event) => onChange({ canonicalUrl: event.target.value })}
              />
              <div>
                <TextareaField
                  label="SEO 説明"
                  name="seoDescription"
                  error={errors.seoDescription}
                  rows={3}
                  maxLength={320}
                  showCount
                  value={value.seoDescription}
                  onChange={(event) => onChange({ seoDescription: event.target.value })}
                />
                <AiSuggestButton
                  request={() => suggestAi('description', bodyText)}
                  disabled={!bodyText}
                  onResult={(seoDescription) => onChange({ seoDescription })}
                />
              </div>
              <MediaField
                label="OG 画像"
                error={errors.ogMediaId}
                value={value.ogMediaId}
                onChange={(ogMediaId) => onChange({ ogMediaId })}
              />
              <label className="flex items-center gap-2 text-sm font-medium text-neutral-800">
                <input
                  type="checkbox"
                  checked={value.noindex}
                  onChange={(event) => onChange({ noindex: event.target.checked })}
                />
                検索エンジンに登録しない
              </label>
              <p className="text-xs text-neutral-600">
                サイトマップとサイト内検索からも除外されます。
              </p>
              <SeoPanel value={value} publicPath={publicPath} />
            </div>
          </details>
        </aside>
      </div>
    </form>
  )
}
