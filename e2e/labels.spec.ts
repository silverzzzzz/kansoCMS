import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('送信内容は選択肢の表示名で、端末と国は言葉で示す', async ({
  page,
  api,
  playwright,
  baseURL,
}) => {
  const slug = `e2e-labels-${uniqueSuffix()}`
  const form = await api.post('/api/v1/forms', {
    data: {
      slug,
      name: '表示名の確認',
      fields: [
        { type: 'text', name: 'name', label: 'お名前' },
        {
          type: 'select',
          name: 'topic',
          label: 'ご用件',
          options: [
            { value: 'consultation', label: 'ご相談' },
            { value: 'other', label: 'その他' },
          ],
        },
      ],
    },
  })
  expect(form.status(), await form.text()).toBe(201)
  const formId = ((await form.json()) as { item: { id: number } }).item.id

  const visitor = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
    },
  })
  try {
    const sent = await visitor.post(`/api/v1/public/forms/${slug}/submissions`, {
      form: { name: '山田 花子', topic: 'consultation' },
    })
    expect(sent.status(), await sent.text()).toBe(201)
  } finally {
    await visitor.dispose()
  }

  await page.goto(`/_admin/forms/${formId}/submissions`)
  await page
    .getByRole('link', { name: /\d{4}\/\d{2}\/\d{2}/ })
    .first()
    .click()
  await expect(page.getByRole('row', { name: /ご用件/ })).toContainText('ご相談')
  await expect(page.getByText('consultation', { exact: true })).toHaveCount(0)
  await expect(page.locator('dd', { hasText: 'Windows の Chrome' })).toBeVisible()
})

test('API キーの権限を言葉で示す', async ({ page }) => {
  await page.goto('/_admin/api-keys')
  const scope = page.getByRole('combobox')
  await expect(scope.locator('option')).toHaveText(['読み取りのみ', '読み取りと書き込み'])
})
