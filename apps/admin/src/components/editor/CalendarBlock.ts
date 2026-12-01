import { mergeAttributes, Node, ReactNodeViewRenderer } from '@tiptap/react'
import { CalendarView } from './BlockViews.tsx'

/** The public calendar (Phase 19): `month` (a table) or `list` (upcoming entries). */
export const CalendarBlock = Node.create({
  name: 'calendar',
  group: 'block',
  atom: true,
  addNodeView() {
    return ReactNodeViewRenderer(CalendarView)
  },
  addAttributes() {
    return { view: { default: 'month' } }
  },
  parseHTML() {
    return [
      {
        tag: 'div[data-kanso-calendar]',
        getAttrs: (element) => ({
          view: element.getAttribute('data-kanso-calendar') === 'list' ? 'list' : 'month',
        }),
      },
    ]
  },
  renderHTML({ HTMLAttributes }) {
    const { view, ...attributes } = HTMLAttributes
    return [
      'div',
      mergeAttributes(attributes, { 'data-kanso-calendar': view, class: 'editor-form-block' }),
      view === 'list' ? 'カレンダー: 予定の一覧' : 'カレンダー: 月の表',
    ]
  },
})
