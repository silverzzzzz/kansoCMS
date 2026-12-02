import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language'
import { type Diagnostic, linter, lintGutter, lintKeymap } from '@codemirror/lint'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useDeferredValue, useEffect, useMemo, useRef } from 'react'
import { type CodeProblem, lintCss, lintHtml } from '../../lib/code-lint.ts'
import './code-editor.css'

export type CodeLanguage = 'css' | 'html'

const LINT: Record<CodeLanguage, (text: string) => CodeProblem[]> = {
  css: (text) => lintCss(text),
  html: (text) => lintHtml(text),
}

/** The editor's own words (search panel, lint panel, announcements) in Japanese. */
const PHRASES = {
  Find: '検索',
  Replace: '置換',
  next: '次へ',
  previous: '前へ',
  all: 'すべて選択',
  'match case': '大文字と小文字を区別',
  regexp: '正規表現',
  'by word': '単語単位',
  replace: '置換',
  'replace all': 'すべて置換',
  close: '閉じる',
  'current match': '現在の一致',
  'on line': '行',
  'replaced match on line $': '$ 行目を置換しました',
  'replaced $ matches': '$ 件を置換しました',
  'Go to line': '行へ移動',
  go: '移動',
  Diagnostics: '確認してほしい箇所',
  'No diagnostics': '確認してほしい箇所はありません',
  Completions: '候補',
  'Control character': '制御文字',
  'Selection deleted': '選択範囲を削除しました',
  'folded code': '折りたたまれたコード',
  unfold: '展開',
  to: '〜',
}

/**
 * Colours after VS Code's light theme, darkened where needed so that every one
 * reaches 4.5:1 on white and on the active line (the stock style has two that
 * do not, and leaves HTML tag names uncoloured).
 */
const highlight = HighlightStyle.define([
  { tag: t.comment, color: '#008000' },
  { tag: [t.tagName, t.className, t.labelName, t.constant(t.className)], color: '#800000' },
  { tag: [t.attributeName, t.propertyName], color: '#c50000' },
  { tag: t.attributeValue, color: '#0000ff' },
  { tag: [t.string, t.special(t.string)], color: '#a31515' },
  { tag: [t.atom, t.color, t.bool, t.character], color: '#0451a5' },
  { tag: [t.number, t.unit], color: '#067d50' },
  { tag: [t.keyword, t.modifier], color: '#af00db' },
  { tag: [t.variableName, t.special(t.variableName)], color: '#001080' },
  { tag: [t.documentMeta, t.processingInstruction], color: '#800000' },
  { tag: t.invalid, color: '#cd3131' },
])

const theme = EditorView.theme({
  '&': { backgroundColor: 'white', fontSize: '12px', height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    lineHeight: '1.6',
  },
  '.cm-content': { paddingBlock: '6px' },
  '.cm-gutters': {
    backgroundColor: 'var(--color-neutral-50)',
    color: 'var(--color-neutral-600)',
    borderRight: '1px solid var(--color-neutral-200)',
  },
  '.cm-panels': { fontSize: '13px' },
})

function lineOf(text: string, offset: number): number {
  let line = 1
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++
  return line
}

const MAX_LISTED = 20

/**
 * A CodeMirror editor for page CSS and HTML blocks, with the problems the
 * checks find listed under it. Loaded lazily (CodeField) so the rest of the
 * admin never downloads it. Uncontrolled inside: typing reports through
 * `onChange`, and a different `value` from outside replaces the text.
 */
export default function CodeEditor({
  language,
  value,
  onChange,
  readOnly = false,
  labelledBy,
  describedBy,
  size = 'inline',
}: {
  language: CodeLanguage
  value: string
  onChange: (value: string) => void
  readOnly?: boolean
  labelledBy: string
  describedBy?: string
  /** `inline` grows with the text up to a limit; `full` fills its container. */
  size?: 'inline' | 'full'
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  const access = useRef(new Compartment())
  const labels = useRef(new Compartment())

  const accessExtension = (locked: boolean): Extension => [
    EditorState.readOnly.of(locked),
    EditorView.editable.of(!locked),
  ]
  const labelExtension = (): Extension =>
    EditorView.contentAttributes.of({
      'aria-labelledby': labelledBy,
      ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      ...(readOnly ? { 'aria-readonly': 'true' } : {}),
    })

  // biome-ignore lint/correctness/useExhaustiveDependencies: built once per language; value, labels and read-only follow through the effects below.
  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const created = new EditorView({
      parent,
      state: EditorState.create({
        doc: latest.current.value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          syntaxHighlighting(highlight),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          rectangularSelection(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          EditorView.lineWrapping,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...completionKeymap,
            ...lintKeymap,
            // Escape, then Tab, still moves on to the next field (CodeMirror's tab focus mode).
            indentWithTab,
          ]),
          language === 'css' ? css() : html({ selfClosingTags: false }),
          linter((current) => LINT[language](current.state.doc.toString()) as Diagnostic[], {
            delay: 300,
          }),
          lintGutter(),
          EditorState.phrases.of(PHRASES),
          theme,
          access.current.of(accessExtension(readOnly)),
          labels.current.of(labelExtension()),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            const next = update.state.doc.toString()
            if (next !== latest.current.value) latest.current.onChange(next)
          }),
        ],
      }),
    })
    view.current = created
    return () => {
      created.destroy()
      view.current = null
    }
  }, [language])

  // A new value from outside (another editor on the same text, a reload) replaces the text.
  useEffect(() => {
    const current = view.current
    if (!current || current.composing) return
    const text = current.state.doc.toString()
    if (text !== value) current.dispatch({ changes: { from: 0, to: text.length, insert: value } })
  }, [value])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the extensions read these props.
  useEffect(() => {
    view.current?.dispatch({
      effects: [
        access.current.reconfigure(accessExtension(readOnly)),
        labels.current.reconfigure(labelExtension()),
      ],
    })
  }, [readOnly, labelledBy, describedBy])

  const checked = useDeferredValue(value)
  const problems = useMemo(() => LINT[language](checked), [language, checked])

  return (
    <div className={size === 'full' ? 'flex h-full min-h-0 flex-col' : undefined}>
      <div
        ref={host}
        className={`code-editor mt-1 border border-neutral-300 ${
          size === 'full' ? 'min-h-0 flex-1' : 'code-editor--inline'
        }`}
      />
      {problems.length > 0 && (
        <div className="mt-2 text-xs font-normal">
          <p className="font-medium text-neutral-800">確認してほしい箇所 ({problems.length})</p>
          <ul className={`mt-1 space-y-0.5 ${size === 'full' ? 'max-h-32 overflow-auto' : ''}`}>
            {problems.slice(0, MAX_LISTED).map((problem) => (
              <li key={`${problem.from}-${problem.message}`}>
                <button
                  type="button"
                  className={`text-left underline-offset-2 hover:underline ${
                    problem.severity === 'error' ? 'text-red-700' : 'text-amber-800'
                  }`}
                  onClick={() => {
                    const current = view.current
                    if (!current) return
                    const at = Math.min(problem.from, current.state.doc.length)
                    current.dispatch({ selection: { anchor: at }, scrollIntoView: true })
                    current.focus()
                  }}
                >
                  {lineOf(checked, problem.from)} 行目: {problem.message}
                </button>
              </li>
            ))}
          </ul>
          {problems.length > MAX_LISTED && (
            <p className="mt-1 text-neutral-600">ほか {problems.length - MAX_LISTED} 件</p>
          )}
        </div>
      )}
    </div>
  )
}
