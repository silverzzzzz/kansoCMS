import { describe, expect, it } from 'vitest'
import { type CodeProblem, type CssSupport, lintCss, lintHtml } from './code-lint.ts'

/** A browser that knows a handful of properties, values and selectors. */
const support: CssSupport = {
  property: (name) => ['color', 'content', 'margin', 'opacity', 'width', 'display'].includes(name),
  value: (property, value) =>
    property === 'color'
      ? ['red', 'rgb(200, 0, 0)', 'inherit'].includes(value)
      : property !== 'display' || ['block', 'grid', 'none'].includes(value),
  selector: (selector) => !selector.includes(':hovr'),
}

/** Each problem as `text at the mark: message`, easy to read in a failure. */
function marks(text: string, problems: CodeProblem[]) {
  return problems.map((p) => `${text.slice(p.from, p.to)} | ${p.severity} | ${p.message}`)
}

describe('lintCss', () => {
  it('passes good CSS, including at-rules with their own descriptors', () => {
    const css = [
      '/* 見出し */',
      'article.page h1, .note { color: red !important; margin: 0 }',
      '@media (max-width: 600px) { .x { display: grid } }',
      '@font-face { font-family: X; src: url(a.woff2) }',
      '@keyframes fade { from { opacity: 0 } 50% { opacity: .5 } }',
      '.y { --gap: 1px; width: var(--gap); -webkit-text-size-adjust: 100% }',
      '.z { color: red; .inner & { margin: 0 } > p { margin: 0 } }',
      '.q::before { content: "a { b"; }',
    ].join('\n')
    expect(lintCss(css, support)).toEqual([])
  })

  it('marks unknown properties, values the browser drops, empty values and bad selectors', () => {
    const css = 'a:hovr, p { colr: red; color: rde; margin: ; display: grid }'
    expect(marks(css, lintCss(css, support))).toEqual([
      'a:hovr | warning | 「a:hovr」は、このブラウザでは使えないセレクタです。',
      'colr | warning | 「colr」は、このブラウザでは使えないプロパティです。つづりを確かめてください。',
      'rde | warning | 「color: rde」は、このブラウザでは使えない値です。',
      'margin: | warning | 「margin」の値がありません。',
    ])
  })

  it('reports braces, comments and strings before anything else', () => {
    expect(marks('.a { color: red', lintCss('.a { color: red', support))).toEqual([
      '{ | error | この「{」を閉じる「}」がありません。',
    ])
    expect(marks('.a { colr: red } }', lintCss('.a { colr: red } }', support))).toEqual([
      '} | error | この「}」に対応する「{」がありません。',
    ])
    expect(marks('.a {} /* open', lintCss('.a {} /* open', support))).toEqual([
      '/* | error | コメントが「*/」で閉じていません。',
    ])
    const string = '.a { content: "open }\n.b {}'
    expect(marks(string, lintCss(string, support))).toEqual([
      '{ | error | この「{」を閉じる「}」がありません。',
      '"open } | error | 文字列が引用符で閉じていません。',
    ])
  })

  it('reports what the parser cannot read', () => {
    const css = '.a { color: red } @media { .b { margin: 0 } } %%% '
    expect(lintCss(css, support).map((p) => p.severity)).toContain('error')
  })

  it('checks structure only when the browser cannot be asked', () => {
    expect(lintCss('a:hovr { colr: rde }', null)).toEqual([])
    expect(lintCss('.a {', null)).toHaveLength(1)
  })
})

describe('lintHtml', () => {
  it('has nothing to say about an empty field', () => {
    // The parser alone marks an empty document as an error.
    expect(lintHtml('', support)).toEqual([])
    expect(lintHtml(' \n ', support)).toEqual([])
    expect(lintCss('', support)).toEqual([])
    expect(lintHtml('ただの文', support)).toEqual([])
  })

  it('passes good HTML, with void elements and end tags HTML lets you omit', () => {
    const html =
      '<div class="a"><p>one<p>two</div><img src="a.png" alt=""><br><ul><li>a<li>b</ul>' +
      '<table><tr><td>1<td>2</table><!-- note --><script>if (a < b) document.write("</p>")</script>'
    expect(lintHtml(html, support)).toEqual([])
  })

  it('marks unclosed elements, wrong and stray end tags, and open comments', () => {
    const html = '<div><section>open</div><span>x</b></span></i><!-- c'
    expect(marks(html, lintHtml(html, support))).toEqual([
      '<section> | error | <section> を閉じる </section> がありません。',
      '</b> | error | </b> は、開いている <span> と合いません。',
      '</i> | error | </i> に対応する <i> がありません。',
      '<!-- | error | コメントが「-->」で閉じていません。',
    ])
  })

  it('checks the CSS inside <style> like the page CSS', () => {
    const html = '<style>.a { colr: red }</style><p>x</p>'
    expect(marks(html, lintHtml(html, support))).toEqual([
      'colr | warning | 「colr」は、このブラウザでは使えないプロパティです。つづりを確かめてください。',
    ])
  })
})
