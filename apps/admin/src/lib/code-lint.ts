import type { SyntaxNode } from '@lezer/common'
import { parser as cssParser } from '@lezer/css'
import { parser as htmlParser } from '@lezer/html'

/**
 * The checks behind the code editor's marks (page CSS and HTML blocks). They
 * only point things out; saving never depends on them. Structure (braces,
 * comments, tags) is checked here; whether a property, value or selector
 * exists is asked of the browser itself (`CSS.supports`), so the answer is
 * "this browser cannot use it", which is also what the visitor's browser does
 * with it: drop it silently.
 */
export type CodeProblem = {
  from: number
  to: number
  severity: 'error' | 'warning'
  message: string
}

/** What the running browser accepts. Injected so tests run without a CSS engine. */
export interface CssSupport {
  property(name: string): boolean
  value(property: string, value: string): boolean
  selector(selector: string): boolean
}

function ask(...args: [string] | [string, string]): boolean {
  try {
    return args.length === 1 ? CSS.supports(args[0]) : CSS.supports(args[0], args[1])
  } catch {
    // An engine that cannot answer is not a reason to mark the author's code.
    return true
  }
}

export const browserCssSupport: CssSupport | null =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    ? {
        // Every known property takes the CSS-wide keyword `inherit`.
        property: (name) => ask(name, 'inherit'),
        value: (property, value) => ask(property, value),
        selector: (selector) => ask(`selector(${selector})`),
      }
    : null

const COMMENT = /\/\*[\s\S]*?\*\//g
/** Values whose meaning is only known when the page runs. */
const LATE_VALUE = /\b(?:var|env|attr)\s*\(/i
/** Prefixed names are written for other browsers on purpose. */
const VENDOR_PREFIX = /^-(?:webkit|moz|ms|o)-/

function shorten(text: string, length = 40): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat
}

/** Braces, comments and strings. Everything else is read only when these hold. */
function scanCss(text: string): CodeProblem[] {
  const problems: CodeProblem[] = []
  const open: number[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end < 0) {
        problems.push({
          from: i,
          to: i + 2,
          severity: 'error',
          message: 'コメントが「*/」で閉じていません。',
        })
        break
      }
      i = end + 2
      continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < text.length && text[j] !== ch && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1
      if (j >= text.length || text[j] !== ch) {
        problems.push({
          from: i,
          to: Math.min(j, text.length),
          severity: 'error',
          message: '文字列が引用符で閉じていません。',
        })
        i = j
        continue
      }
      i = j + 1
      continue
    }
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '{') open.push(i)
    else if (ch === '}') {
      if (open.pop() === undefined) {
        problems.push({
          from: i,
          to: i + 1,
          severity: 'error',
          message: 'この「}」に対応する「{」がありません。',
        })
      }
    }
    i++
  }
  for (const at of open) {
    problems.push({
      from: at,
      to: at + 1,
      severity: 'error',
      message: 'この「{」を閉じる「}」がありません。',
    })
  }
  return problems.sort((a, b) => a.from - b.from)
}

/** Split a selector list at its top-level commas, keeping each part's offset. */
function splitSelectorList(text: string): { text: string; at: number }[] {
  const parts: { text: string; at: number }[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (ch === ',' && depth === 0) {
      parts.push({ text: text.slice(start, i), at: start })
      start = i + 1
    }
  }
  parts.push({ text: text.slice(start), at: start })
  return parts
}

function hasAncestor(node: SyntaxNode, name: string): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === name) return true
  }
  return false
}

export function lintCss(
  text: string,
  support: CssSupport | null = browserCssSupport,
): CodeProblem[] {
  if (!text.trim()) return []
  const structural = scanCss(text)
  // A missing brace makes everything after it read differently; fix it first.
  if (structural.length > 0) return structural

  const problems: CodeProblem[] = []
  const slice = (node: { from: number; to: number }) => text.slice(node.from, node.to)

  function checkSelector(ruleSet: SyntaxNode) {
    // Nested rules may start with a combinator or `&`, which selector() rejects.
    if (!support || hasAncestor(ruleSet, 'RuleSet')) return
    const block = ruleSet.getChild('Block')
    if (!block) return
    const list = text.slice(ruleSet.from, block.from)
    for (const part of splitSelectorList(list)) {
      const selector = part.text.replace(COMMENT, ' ').trim()
      if (!selector || support.selector(selector)) continue
      const from = ruleSet.from + part.at + (part.text.length - part.text.trimStart().length)
      problems.push({
        from,
        to: from + part.text.trim().length,
        severity: 'warning',
        message: `「${shorten(selector)}」は、このブラウザでは使えないセレクタです。`,
      })
    }
  }

  function checkDeclaration(declaration: SyntaxNode) {
    // Only style rules and keyframes hold ordinary properties; @font-face,
    // @page, @property and the like have descriptors of their own.
    const owner = declaration.parent?.name === 'Block' ? declaration.parent.parent?.name : null
    if (!support || (owner !== 'RuleSet' && owner !== 'KeyframeList')) return
    const nameNode = declaration.getChild('PropertyName')
    if (!nameNode) return
    const name = slice(nameNode)
    const property = name.toLowerCase()
    if (VENDOR_PREFIX.test(property)) return
    if (!support.property(property)) {
      problems.push({
        from: nameNode.from,
        to: nameNode.to,
        severity: 'warning',
        message: `「${name}」は、このブラウザでは使えないプロパティです。つづりを確かめてください。`,
      })
      return
    }
    const colon = declaration.getChild(':')
    if (!colon) return
    const important = declaration.getChild('Important')
    const valueTo = important ? important.from : declaration.to
    const raw = text.slice(colon.to, valueTo)
    const value = raw.replace(COMMENT, ' ').trim()
    if (!value) {
      problems.push({
        from: nameNode.from,
        to: colon.to,
        severity: 'warning',
        message: `「${name}」の値がありません。`,
      })
      return
    }
    if (LATE_VALUE.test(value) || support.value(property, value)) return
    const from = colon.to + (raw.length - raw.trimStart().length)
    problems.push({
      from,
      to: from + raw.trim().length,
      severity: 'warning',
      message: `「${name}: ${shorten(value)}」は、このブラウザでは使えない値です。`,
    })
  }

  cssParser.parse(text).iterate({
    enter(ref) {
      if (ref.type.isError) {
        problems.push({
          from: ref.from,
          to: ref.to,
          severity: 'error',
          message: 'CSS として読めない書き方です。',
        })
        return false
      }
      if (ref.name === 'RuleSet') checkSelector(ref.node)
      else if (ref.name === 'Declaration') {
        checkDeclaration(ref.node)
        return false
      }
      return undefined
    },
  })
  return problems.sort((a, b) => a.from - b.from)
}

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

/** Elements whose end tag HTML lets you leave out. */
const OPTIONAL_END = new Set([
  'p',
  'li',
  'dt',
  'dd',
  'option',
  'optgroup',
  'tr',
  'td',
  'th',
  'thead',
  'tbody',
  'tfoot',
  'colgroup',
  'caption',
  'rb',
  'rt',
  'rtc',
  'rp',
  'html',
  'head',
  'body',
])

export function lintHtml(
  text: string,
  support: CssSupport | null = browserCssSupport,
): CodeProblem[] {
  // The parser marks an empty document as an error; an empty field is fine.
  if (!text.trim()) return []
  const problems: CodeProblem[] = []
  const tagName = (node: SyntaxNode | null) => {
    const name = node?.getChild('TagName')
    return name ? text.slice(name.from, name.to).toLowerCase() : null
  }
  // Where an unclosed element ends: the parser's own error mark there says the same thing.
  const unclosedEnds = new Set<number>()

  htmlParser.parse(text).iterate({
    enter(ref) {
      switch (ref.name) {
        case 'Element': {
          const open = ref.node.getChild('OpenTag')
          const name = tagName(open)
          if (!open || !name || ref.node.getChild('CloseTag')) break
          if (VOID_ELEMENTS.has(name) || OPTIONAL_END.has(name)) break
          unclosedEnds.add(ref.to)
          problems.push({
            from: open.from,
            to: open.to,
            severity: 'error',
            message: `<${name}> を閉じる </${name}> がありません。`,
          })
          break
        }
        case 'MismatchedCloseTag': {
          const name = tagName(ref.node)
          const parent = ref.node.parent
          const openName = parent?.name === 'Element' ? tagName(parent.getChild('OpenTag')) : null
          problems.push({
            from: ref.from,
            to: ref.to,
            severity: 'error',
            message: openName
              ? `</${name}> は、開いている <${openName}> と合いません。`
              : `</${name}> に対応する <${name}> がありません。`,
          })
          return false
        }
        case 'Comment':
          if (!text.slice(ref.from, ref.to).endsWith('-->')) {
            problems.push({
              from: ref.from,
              to: Math.min(ref.from + 4, ref.to),
              severity: 'error',
              message: 'コメントが「-->」で閉じていません。',
            })
          }
          return false
        case 'StyleText':
          // The CSS inside <style> gets the same checks as the page's CSS.
          for (const problem of lintCss(text.slice(ref.from, ref.to), support)) {
            problems.push({ ...problem, from: problem.from + ref.from, to: problem.to + ref.from })
          }
          return false
      }
      if (ref.type.isError) {
        if (!(ref.from === ref.to && unclosedEnds.has(ref.to))) {
          problems.push({
            from: ref.from,
            to: ref.to,
            severity: 'error',
            message: 'HTML として読めない書き方です。',
          })
        }
        return false
      }
      return undefined
    },
  })
  return problems.sort((a, b) => a.from - b.from)
}
