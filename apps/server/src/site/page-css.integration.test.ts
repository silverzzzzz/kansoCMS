import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

const admin = { allowRawHtml: true }

describe('page CSS', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  it('goes into the head of its own page only, unable to close the style element', async () => {
    await test.kanso.pages.create(
      {
        title: 'Styled',
        slug: 'styled',
        status: 'published',
        customCss: '.gcal-frame { width: 100% }\n/* </STYLE><script>alert(1)</script> */',
      },
      admin,
    )
    await test.kanso.pages.create({ title: 'Plain', slug: 'plain', status: 'published' }, admin)

    const html = await (await test.request('/styled')).text()
    const head = html.slice(0, html.indexOf('</head>'))
    expect(head).toContain(
      '<style data-kanso-page-css="">.gcal-frame { width: 100% }\n/* <\\/STYLE><script>alert(1)</script> */</style>',
    )
    // The theme's own stylesheet comes first, so the page's rules win.
    expect(head.indexOf('/themes/')).toBeLessThan(head.indexOf('data-kanso-page-css'))
    expect(await (await test.request('/plain')).text()).not.toContain('data-kanso-page-css')
  })

  it('is changed by administrators only', async () => {
    const page = await test.kanso.pages.create({ title: 'Styled', slug: 'styled' }, admin)
    const patch = (customCss: string) =>
      test.request(`/api/v1/pages/${page.id}`, { method: 'PATCH', json: { customCss } })

    await test.signIn({ role: 'editor', email: 'editor@example.com' })
    const refused = await patch('p { color: red }')
    expect(refused.status).toBe(403)
    // Saving other fields with the CSS as it is still works.
    const kept = await test.request(`/api/v1/pages/${page.id}`, {
      method: 'PATCH',
      json: { title: 'Styled again', customCss: null },
    })
    expect(kept.status).toBe(200)

    await test.signIn({ role: 'admin', email: 'owner@example.com' })
    const saved = await patch('p { color: red }')
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as { item: { customCss: string } }).item.customCss).toBe(
      'p { color: red }',
    )
  })
})
