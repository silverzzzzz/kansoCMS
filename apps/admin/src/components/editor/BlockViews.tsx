import { richTextDocSchema } from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { type NodeViewProps, NodeViewWrapper } from '@tiptap/react'
import { useContext, useId, useState } from 'react'
import { calendarSettingsQuery, formsListQuery } from '../../api/queries.ts'
import { CodeField } from '../code/CodeField.tsx'
import { CodeWorkspace } from '../code/CodeWorkspace.tsx'
import {
  type DraftPreviewRequest,
  PREVIEW_FOCUS_ATTRIBUTE,
  pagePreview,
} from '../code/DraftPreview.tsx'
import { FormPicker } from '../forms/FormPicker.tsx'
import { DraftContext } from './draft-context.ts'

export function ImageView({ node, updateAttributes }: NodeViewProps) {
  const id = useId()
  return (
    <NodeViewWrapper className="editor-image-block" contentEditable={false}>
      <img
        src={node.attrs.src}
        alt={node.attrs.alt ?? ''}
        title={node.attrs.title ?? undefined}
        width={node.attrs.width ?? undefined}
        height={node.attrs.height ?? undefined}
        data-drag-handle
      />
      <details className="editor-node-controls">
        <summary>代替テキストを編集</summary>
        <label htmlFor={id}>代替テキスト</label>
        <input
          id={id}
          className="admin-field"
          value={node.attrs.alt ?? ''}
          onChange={(event) => updateAttributes({ alt: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229)
              event.preventDefault()
          }}
        />
      </details>
    </NodeViewWrapper>
  )
}

/**
 * The body as it stands, with this block marked so the preview opens at it.
 * The mark goes only into what is sent for the preview, never into the page.
 */
function blockPreview(
  editor: NodeViewProps['editor'],
  getPos: NodeViewProps['getPos'],
  draft: { title: string; customCss: string | null } | null,
): DraftPreviewRequest | null {
  const pos = getPos()
  const node = typeof pos === 'number' ? editor.state.doc.nodeAt(pos) : null
  if (typeof pos !== 'number' || node?.type.name !== 'rawHtml') return null
  const marked = editor.state.tr.setNodeAttribute(
    pos,
    'html',
    `<span ${PREVIEW_FOCUS_ATTRIBUTE}></span>${node.attrs.html}`,
  )
  const parsed = richTextDocSchema.safeParse(marked.doc.toJSON())
  if (!parsed.success) return null
  return pagePreview({
    title: draft?.title ?? '',
    bodyJson: parsed.data,
    customCss: draft?.customCss ?? null,
  })
}

export function HtmlView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  // The code editor loads when the block is opened, not with every page that has one.
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const draft = useContext(DraftContext)
  const html: string = node.attrs.html
  const update = (value: string) => updateAttributes({ html: value })
  return (
    <NodeViewWrapper contentEditable={false}>
      <details
        className="editor-node-controls"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>HTML ブロックを編集</summary>
        {open && (
          <CodeField
            label="HTML ソース"
            language="html"
            value={html}
            onChange={update}
            onExpand={() => setExpanded(true)}
          />
        )}
      </details>
      {expanded && (
        <CodeWorkspace
          title="HTML ブロック"
          label="HTML ソース"
          language="html"
          value={html}
          onChange={update}
          preview={blockPreview(editor, getPos, draft)}
          onClose={() => setExpanded(false)}
        />
      )}
    </NodeViewWrapper>
  )
}

export function CalendarView({ node, updateAttributes }: NodeViewProps) {
  const id = useId()
  const bookingId = useId()
  const month = node.attrs.view !== 'list'
  const booking: string | null = node.attrs.booking ?? null
  // Booking forms exist only with the calendar on; the choice appears with them.
  const calendarOn = useQuery(calendarSettingsQuery).data?.enabled === true
  const bookingForms = (
    useQuery({ ...formsListQuery, enabled: calendarOn }).data?.items ?? []
  ).filter((form) => form.kind === 'booking')
  const showBooking = month && (booking !== null || (calendarOn && bookingForms.length > 0))
  return (
    <NodeViewWrapper className="editor-node-controls editor-form-controls" contentEditable={false}>
      <span className="editor-form-block">カレンダー</span>
      <span className="editor-calendar-view">
        <label htmlFor={id}>表示</label>
        <select
          id={id}
          className="admin-field"
          value={month ? 'month' : 'list'}
          onChange={(event) => updateAttributes({ view: event.target.value })}
        >
          <option value="month">月の表</option>
          <option value="list">これからの予定の一覧</option>
        </select>
      </span>
      {showBooking && (
        <span className="editor-calendar-view">
          <label htmlFor={bookingId}>予約の空き</label>
          <select
            id={bookingId}
            className="admin-field"
            value={booking ?? ''}
            onChange={(event) => updateAttributes({ booking: event.target.value || null })}
          >
            <option value="">出さない</option>
            {bookingForms.map((form) => (
              <option key={form.id} value={form.slug}>
                {form.name}
              </option>
            ))}
            {booking !== null && !bookingForms.some((form) => form.slug === booking) && (
              <option value={booking}>{booking} (予約フォームが見つかりません)</option>
            )}
          </select>
        </span>
      )}
    </NodeViewWrapper>
  )
}

export function FormView({ node, updateAttributes }: NodeViewProps) {
  const [open, setOpen] = useState(false)
  return (
    <NodeViewWrapper className="editor-node-controls editor-form-controls" contentEditable={false}>
      <span className="editor-form-block">{`フォーム: ${node.attrs.slug}`}</span>
      <button type="button" onClick={() => setOpen(true)}>
        フォームを変更
      </button>
      <FormPicker
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(slug) => {
          updateAttributes({ slug })
          setOpen(false)
        }}
      />
    </NodeViewWrapper>
  )
}
