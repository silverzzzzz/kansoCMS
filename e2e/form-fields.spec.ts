import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/**
 * Radio buttons, groups of checkboxes, dates and numbers (Phase 20 T118): set up
 * in the form builder, answered on the public page without JavaScript, read in
 * the admin with the option labels.
 */
const options = [
  { value: 'morning', label: '午前' },
  { value: 'afternoon', label: '午後' },
  { value: 'evening', label: '夕方' },
]

test('ラジオ・複数選択・日付・数字の項目を作り、公開ページで答え、管理画面で読める', async ({
  page,
  browser,
  api,
}, testInfo) => {
  const suffix = uniqueSuffix()
  const slug = `e2e-fields-${suffix}`

  await test.step('the form builder offers the new kinds with their settings', async () => {
    await page.goto('/_admin/forms/new')
    const field = page
      .locator('div.mt-4.space-y-4 > div.border.border-neutral-200.bg-white.p-5')
      .first()
    const kind = field.getByLabel(/^種類/)
    await kind.selectOption('radio')
    await expect(field.getByRole('heading', { name: '選択肢' })).toBeVisible()
    await expect(field.getByLabel('プレースホルダー')).toHaveCount(0)
    await field.getByLabel('表示名').first().fill('午前')
    await kind.selectOption('checkboxes')
    // The options carry over when the kind changes between option kinds.
    await expect(field.getByLabel('表示名').first()).toHaveValue('午前')
    await kind.selectOption('number')
    await expect(field.getByLabel('最小値 (任意)')).toBeVisible()
    await expect(field.getByLabel('最大値 (任意)')).toBeVisible()
    await expect(field.getByLabel('整数だけ受け付ける')).toBeChecked()
    await kind.selectOption('date')
    await expect(field.getByLabel('最小値 (任意)')).toHaveCount(0)
  })

  const created = await api.post('/api/v1/forms', {
    data: {
      slug,
      name: `E2E 項目 ${suffix}`,
      successMessage: 'E2E 受け付けました',
      fields: [
        { type: 'radio', name: 'plan', label: '時間帯', required: true, options },
        { type: 'checkboxes', name: 'topics', label: '関心のある時間', options },
        { type: 'date', name: 'day', label: '希望日', required: true },
        { type: 'number', name: 'people', label: '人数', required: true, min: 1, max: 8 },
      ],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const formId = ((await created.json()) as { item: { id: number } }).item.id
  const pagePath = `e2e-fields-page-${suffix}`
  const pageResponse = await api.post('/api/v1/pages', {
    data: {
      title: 'E2E 項目のページ',
      slug: pagePath,
      status: 'published',
      bodyJson: { type: 'doc', content: [{ type: 'form', attrs: { slug } }] },
    },
  })
  expect(pageResponse.status(), await pageResponse.text()).toBe(201)

  await test.step('answer on the public page without JavaScript', async () => {
    const baseURL = testInfo.project.use.baseURL
    if (typeof baseURL !== 'string') throw new Error('Playwright baseURL is not configured')
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL })
    const visitor = await context.newPage()
    try {
      await visitor.goto(`/${pagePath}`)
      const time = visitor.getByRole('group', { name: /^時間帯/ })
      await expect(time.getByRole('radio')).toHaveCount(3)
      await time.getByRole('radio', { name: '午後' }).check()
      const topics = visitor.getByRole('group', { name: '関心のある時間' })
      await topics.getByRole('checkbox', { name: '午前' }).check()
      await topics.getByRole('checkbox', { name: '夕方' }).check()
      await visitor.getByLabel(/^希望日/).fill('2026-12-24')
      const people = visitor.getByRole('spinbutton', { name: /^人数/ })
      await people.fill('9')

      // The server checks the range too (browser validation is switched off for the test).
      await visitor.locator('form.kanso-form').evaluate((form: HTMLFormElement) => {
        form.noValidate = true
      })
      await visitor.getByRole('button', { name: '送信' }).click()
      await expect(visitor.getByText('8 以下を入力してください')).toBeVisible()
      // Everything else is kept for the second try.
      await expect(topics.getByRole('checkbox', { name: '夕方' })).toBeChecked()
      await expect(time.getByRole('radio', { name: '午後' })).toBeChecked()

      await visitor.getByRole('spinbutton', { name: /^人数/ }).fill('3')
      await visitor.getByRole('button', { name: '送信' }).click()
      await expect(visitor.locator('.kanso-form--success')).toContainText('E2E 受け付けました')
    } finally {
      await context.close()
    }
  })

  await test.step('read the answer in the admin with the option labels', async () => {
    const list = await api.get(`/api/v1/forms/${formId}/submissions`)
    const submission = ((await list.json()) as { items: { id: number; dataJson: unknown }[] })
      .items[0]
    expect(submission?.dataJson).toEqual({
      plan: 'afternoon',
      topics: ['morning', 'evening'],
      day: '2026-12-24',
      people: '3',
    })
    await page.goto(`/_admin/forms/${formId}/submissions/${submission?.id}`)
    const table = page.locator('table')
    await expect(table.getByRole('row', { name: /時間帯/ })).toContainText('午後')
    await expect(table.getByRole('row', { name: /関心のある時間/ })).toContainText('午前、夕方')
    await expect(table.getByRole('row', { name: /人数/ })).toContainText('3')
  })
})
