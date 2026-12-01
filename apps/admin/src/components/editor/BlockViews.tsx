import { useQuery } from '@tanstack/react-query'
import { type NodeViewProps, NodeViewWrapper } from '@tiptap/react'
import { useId, useState } from 'react'
import { calendarSettingsQuery, formsListQuery } from '../../api/queries.ts'
import { FormPicker } from '../forms/FormPicker.tsx'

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

export function HtmlView({ node, updateAttributes }: NodeViewProps) {
  const id = useId()
  return (
    <NodeViewWrapper contentEditable={false}>
      <details className="editor-node-controls">
        <summary>HTML ブロックを編集</summary>
        <label htmlFor={id}>HTML ソース</label>
        <textarea
          id={id}
          className="admin-field"
          rows={5}
          spellCheck={false}
          value={node.attrs.html}
          onChange={(event) => updateAttributes({ html: event.target.value })}
        />
      </details>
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
