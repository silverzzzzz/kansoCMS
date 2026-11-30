import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** A shortcut can arrive after the caret moves but before the browser fires selectionchange. */
export function currentTextSelection(view: EditorView) {
  const current = view.state.selection
  const native = view.dom.ownerDocument.getSelection()
  if (
    !(current instanceof TextSelection) ||
    !view.hasFocus() ||
    !native?.anchorNode ||
    !native.focusNode ||
    !view.dom.contains(native.anchorNode) ||
    !view.dom.contains(native.focusNode)
  ) {
    return current
  }
  const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset)
  const head = view.posAtDOM(native.focusNode, native.focusOffset)
  return TextSelection.between(view.state.doc.resolve(anchor), view.state.doc.resolve(head))
}
