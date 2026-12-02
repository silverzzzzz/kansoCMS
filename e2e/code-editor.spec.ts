import AxeBuilder from '@axe-core/playwright'
import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test'
import { saveButton, test } from './editor-fixtures.ts'
import { E2E_PREFIX, uniqueSuffix } from './helpers.ts'

/**
 * The code editor (Phase 22): page CSS and HTML blocks in CodeMirror, with
 * marks for mistakes, and the large editor with a preview of the unsaved page.
 * The e2e-… pages go in the usual cleanup.
 */
async function createPage(api: APIRequestContext, title: string, bodyJson?: unknown) {
  const slug = `${E2E_PREFIX}code-${uniqueSuffix()}`
  const response = await api.post('/api/v1/pages', {
    data: { title, slug, status: 'published', ...(bodyJson ? { bodyJson } : {}) },
  })
  expect(response.status(), await response.text()).toBe(201)
  return { id: ((await response.json()) as { item: { id: number } }).item.id, slug }
}

async function savePage(page: Page, id: number) {
  const save = page.waitForResponse(
    (res) => res.url().endsWith(`/api/v1/pages/${id}`) && res.request().method() === 'PATCH',
  )
  await saveButton(page).click()
  expect((await save).ok()).toBe(true)
}

/**
 * The colour the preview frame (or a public page) gives an element. The
 * preview reloads on every change, so a read that meets a reload just tries again.
 */
function colorOf(element: Locator) {
  return () =>
    element
      .evaluate((node) => getComputedStyle(node).color, null, { timeout: 2_000 })
      .catch(() => null)
}

async function expectNoSeriousViolations(page: Page) {
  // axe hangs on the sandboxed srcdoc preview, which never runs script.
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('iframe[title="プレビュー"]')
    .analyze()
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({ rule: violation.id, targets: violation.nodes.map((n) => n.target) }))
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([])
}

test('ページの CSS を広げて編集すると、書くたびにプレビューが変わり、書き間違いを知らせる', async ({
  page,
  api,
}) => {
  const title = `E2E コード ${uniqueSuffix()}`
  const { id, slug } = await createPage(api, title)
  await page.goto(`/_admin/pages/${id}`)
  await page.getByText('このページの CSS').click()

  // The small editor closes brackets and indents with Tab.
  const inline = page.getByRole('textbox', { name: 'CSS', exact: true })
  await inline.click()
  await page.keyboard.type('.x {')
  await expect(inline).toHaveText('.x {}')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('margin: 0')
  await expect
    .poll(() => inline.locator('.cm-line').allTextContents())
    .toEqual(['.x {', expect.stringMatching(/^ {4}margin: 0$/), '}'])

  await page.getByRole('button', { name: '広げて編集・プレビュー' }).click()
  const dialog = page.getByRole('dialog', { name: 'このページの CSS' })
  await expect(dialog).toBeVisible()
  const editor = dialog.getByRole('textbox', { name: 'CSS', exact: true })
  await expect(editor).toContainText('margin: 0')
  await editor.fill('article.page h1 { color: rgb(0, 128, 0); colr: red }')

  const heading = dialog
    .frameLocator('iframe[title="プレビュー"]')
    .getByRole('heading', { level: 1, name: title })
  await expect.poll(colorOf(heading)).toBe('rgb(0, 128, 0)')
  await expect(
    dialog.getByRole('button', {
      name: '1 行目: 「colr」は、このブラウザでは使えないプロパティです。つづりを確かめてください。',
    }),
  ).toBeVisible()
  await expect(dialog.locator('.cm-lintRange-warning')).toHaveCount(1)
  await expectNoSeriousViolations(page)

  // Correcting it clears the mark; the preview follows each change.
  await editor.fill('article.page h1 { color: rgb(0, 0, 160) }')
  await expect.poll(colorOf(heading)).toBe('rgb(0, 0, 160)')
  await expect(dialog.getByText('確認してほしい箇所')).toHaveCount(0)

  // Closing keeps the text in the page's field; saving publishes it.
  await dialog.getByRole('button', { name: '閉じる' }).click()
  await expect(dialog).toBeHidden()
  await expect(inline).toHaveText('article.page h1 { color: rgb(0, 0, 160) }')
  await savePage(page, id)
  await page.goto(`/${slug}`)
  await expect
    .poll(colorOf(page.getByRole('heading', { level: 1, name: title })))
    .toBe('rgb(0, 0, 160)')
})

test('HTML ブロックを広げて編集すると、閉じ忘れを知らせ、プレビューにその場で出る', async ({
  page,
  api,
}) => {
  const title = `E2E HTML ${uniqueSuffix()}`
  const { id, slug } = await createPage(api, title, {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'ブロックの前' }] },
      { type: 'rawHtml', attrs: { html: '<p class="e2e-html">最初</p>' } },
    ],
  })
  await page.goto(`/_admin/pages/${id}`)
  const body = page.getByRole('textbox', { name: '本文', exact: true })
  await body.getByText('HTML ブロックを編集').click()
  await expect(body.getByLabel('HTML ソース')).toHaveText('<p class="e2e-html">最初</p>')
  await body.getByRole('button', { name: '広げて編集・プレビュー' }).click()

  const dialog = page.getByRole('dialog', { name: 'HTML ブロック' })
  const editor = dialog.getByRole('textbox', { name: 'HTML ソース' })
  const preview = dialog.frameLocator('iframe[title="プレビュー"]')
  await expect(preview.getByText('最初')).toBeVisible()

  await editor.fill('<div class="e2e-html"><strong>書きかけ</strong>')
  await expect(preview.locator('.e2e-html strong')).toHaveText('書きかけ')
  await expect(
    dialog.getByRole('button', { name: '1 行目: <div> を閉じる </div> がありません。' }),
  ).toBeVisible()
  await expect(preview.getByText('ブロックの前')).toBeVisible()

  await editor.fill('<div class="e2e-html"><strong>できあがり</strong></div>')
  await expect(preview.locator('.e2e-html strong')).toHaveText('できあがり')
  await expect(dialog.getByText('確認してほしい箇所')).toHaveCount(0)
  await expectNoSeriousViolations(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await savePage(page, id)
  await page.goto(`/${slug}`)
  await expect(page.locator('.e2e-html strong')).toHaveText('できあがり')
})

test('本文の最後がブロックのページは、開いて押しただけでは変更ありにならない', async ({
  page,
  api,
}) => {
  const { id } = await createPage(api, `E2E 末尾 ${uniqueSuffix()}`, {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'ブロックの前' }] },
      { type: 'rawHtml', attrs: { html: '<p>最後のブロック</p>' } },
    ],
  })
  await page.goto(`/_admin/pages/${id}`)
  const body = page.getByRole('textbox', { name: '本文', exact: true })
  await body.getByText('HTML ブロックを編集').click()
  // The editor puts an empty paragraph below the final block so that the cursor can go there.
  await expect(body.locator(':scope > p')).toHaveCount(2)
  await page.waitForTimeout(500)
  await expect(page.getByText('未保存の変更があります')).toHaveCount(0)

  // Writing in it is an edit, and saving keeps it.
  await body.locator(':scope > p').last().click()
  await page.keyboard.type('ブロックの後')
  await expect(page.getByText('未保存の変更があります')).toBeVisible()
  await savePage(page, id)
  const saved = await (await api.get(`/api/v1/pages/${id}`)).json()
  expect(saved.item.bodyJson.content.at(-1)).toEqual({
    type: 'paragraph',
    content: [{ type: 'text', text: 'ブロックの後' }],
  })
})

test('スマートフォンの幅では、編集とプレビューを切り替えて見る', async ({ page, api }) => {
  const title = `E2E 狭い画面 ${uniqueSuffix()}`
  const { id } = await createPage(api, title)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/_admin/pages/${id}`)
  await page.getByText('このページの CSS').click()
  await page.getByRole('button', { name: '広げて編集・プレビュー' }).click()

  const dialog = page.getByRole('dialog', { name: 'このページの CSS' })
  const editor = dialog.getByRole('textbox', { name: 'CSS', exact: true })
  const frame = dialog.locator('iframe[title="プレビュー"]')
  await expect(editor).toBeVisible()
  await expect(frame).toBeHidden()
  await editor.fill('article.page h1 { color: rgb(128, 0, 128) }')

  await dialog.getByRole('button', { name: 'プレビュー', exact: true }).click()
  await expect(editor).toBeHidden()
  await expect(frame).toBeVisible()
  await expect
    .poll(
      colorOf(
        dialog
          .frameLocator('iframe[title="プレビュー"]')
          .getByRole('heading', { level: 1, name: title }),
      ),
    )
    .toBe('rgb(128, 0, 128)')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  await dialog.getByRole('button', { name: '編集', exact: true }).click()
  await expect(editor).toBeVisible()
})
