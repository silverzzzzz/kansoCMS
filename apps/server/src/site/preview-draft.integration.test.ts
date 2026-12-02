import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

/** A body with a paragraph, a raw HTML block and a calendar, as the editor sends it. */
function body(html = '<aside class="promo">Trusted</aside>') {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '書きかけの本文' }] },
      { type: 'rawHtml', attrs: { html } },
    ],
  }
}

describe('draft page preview', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  const preview = (json: unknown) => test.request('/preview/draft/page', { method: 'POST', json })

  it('renders an unsaved body with its CSS in the theme, never cached or indexed', async () => {
    await test.signIn({ role: 'admin' })
    const response = await preview({
      title: '下書きのページ',
      bodyJson: body(),
      customCss: '  .promo { color: rgb(200, 0, 0) }\n/* </style><script>x</script> */ ',
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const html = await response.text()
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).toContain('noindex')
    // Trimmed like a saved CSS, after the theme's stylesheet, unable to close its element.
    expect(head).toContain(
      '<style data-kanso-page-css="">.promo { color: rgb(200, 0, 0) }\n/* <\\/style><script>x</script> */</style>',
    )
    expect(head.indexOf('/themes/')).toBeLessThan(head.indexOf('data-kanso-page-css'))
    expect(html).toContain('<h1>下書きのページ</h1>')
    expect(html).toContain('<p>書きかけの本文</p>')
    expect(html).toContain('<aside class="promo">Trusted</aside>')
  })

  it('fills in calendars and forms the way the public page does', async () => {
    await test.signIn({ role: 'admin' })
    await test.request('/api/v1/settings/calendar', { method: 'PUT', json: { enabled: true } })
    const response = await preview({
      title: 'カレンダー',
      bodyJson: { type: 'doc', content: [{ type: 'calendar', attrs: { view: 'month' } }] },
    })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('<table')
    expect(html).not.toContain('data-kanso-calendar=')
  })

  it('refuses raw HTML and CSS to editors, as saving does, and everything to visitors', async () => {
    await test.signIn({ role: 'editor', email: 'editor@example.com' })
    expect((await preview({ title: 'x', bodyJson: body() })).status).toBe(403)
    expect((await preview({ title: 'x', customCss: 'p { color: red }' })).status).toBe(403)
    // Blank CSS is no CSS, and a body without raw HTML is fine.
    const plain = await preview({
      title: 'x',
      customCss: '  ',
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ok' }] }],
      },
    })
    expect(plain.status).toBe(200)
    expect(await plain.text()).not.toContain('data-kanso-page-css')

    test.signOut()
    expect((await preview({ title: 'x', bodyJson: body() })).status).toBe(401)
  })

  it('still renders section drafts for the customize editor', async () => {
    await test.signIn({ role: 'admin' })
    const response = await preview({ title: 'セクション', sections: [] })
    expect(response.status).toBe(200)
    expect(await response.text()).not.toContain('<article class="page">')
  })
})
