import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react'
import { CalendarView } from './BlockViews.tsx'

/**
 * The public calendar (Phase 19): `month` (a table) or `list` (upcoming
 * entries). A month table may name a booking form (`booking`, its slug) to
 * mark each day ○△× by that form's places (Phase 20).
 */
export const CalendarBlock = Node.create({
  name: 'calendar',
  group: 'block',
  atom: true,
  addNodeView() {
    return ReactNodeViewRenderer(CalendarView)
  },
  addAttributes() {
    return { view: { default: 'month' }, booking: { default: null } }
  },
  parseHTML() {
    return [
      {
        tag: 'div[data-kanso-calendar]',
        getAttrs: (element) => ({
          view: element.getAttribute('data-kanso-calendar') === 'list' ? 'list' : 'month',
          booking: element.getAttribute('data-kanso-booking') || null,
        }),
      },
    ]
  },
  renderHTML({ HTMLAttributes }) {
    const { view, booking, ...attributes } = HTMLAttributes
    const marked = view !== 'list' && typeof booking === 'string' && booking !== ''
    return [
      'div',
      mergeAttributes(attributes, {
        'data-kanso-calendar': view,
        ...(marked ? { 'data-kanso-booking': booking } : {}),
        class: 'editor-form-block',
      }),
      view === 'list'
        ? 'カレンダー: 予定の一覧'
        : marked
          ? `カレンダー: 月の表 (予約の空き: ${booking})`
          : 'カレンダー: 月の表',
    ]
  },
})
