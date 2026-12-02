import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'

test('設定は目次から移動でき、言語とタイムゾーンを選んで保存できる', async ({ page, api }) => {
  const before = (await (await api.get('/api/v1/settings')).json()).site
  try {
    await page.goto('/_admin/settings')
    const contents = page.getByRole('navigation', { name: '設定の項目' })
    await contents.getByRole('link', { name: '検索エンジン' }).click()
    await expect(page.getByRole('heading', { name: '検索エンジン', level: 3 })).toBeInViewport()

    const language = page.getByRole('combobox', { name: '言語' })
    await expect(language.locator('option')).toHaveText(['日本語', 'English (英語)'])
    const zone = page.getByRole('combobox', { name: 'タイムゾーン' })
    await expect(zone.locator('option', { hasText: 'Asia/Tokyo (日本)' })).toHaveCount(1)

    await language.selectOption('en')
    await zone.selectOption('Europe/Paris')
    await page.getByRole('button', { name: 'サイト設定を保存' }).click()
    await expect(page.getByText('保存しました', { exact: true }).first()).toBeVisible()
    const after = (await (await api.get('/api/v1/settings')).json()).site
    expect(after.locale).toBe('en')
    expect(after.timezone).toBe('Europe/Paris')
  } finally {
    await api.put('/api/v1/settings/site', { data: before })
  }
})

test('カスタム head と body 末尾はコードエディターで書け、閉じ忘れを知らせる', async ({
  page,
  api,
}) => {
  const before = (await (await api.get('/api/v1/settings')).json()).site
  try {
    await page.goto('/_admin/settings')
    await page
      .getByRole('navigation', { name: '設定の項目' })
      .getByRole('link', { name: 'コードの追加' })
      .click()
    const head = page.getByRole('textbox', { name: 'カスタム head' })
    await head.fill('<meta name="e2e-code" content="1">\n<div>')
    await expect(
      page.getByRole('button', { name: '2 行目: <div> を閉じる </div> がありません。' }),
    ).toBeVisible()
    await head.fill('<meta name="e2e-code" content="1">')
    await expect(page.getByText('確認してほしい箇所')).toHaveCount(0)
    await page
      .getByRole('textbox', { name: 'カスタム body 末尾' })
      .fill('<div id="e2e-body-end">末尾のコード</div>')
    await page.getByRole('button', { name: 'サイト設定を保存' }).click()
    await expect(page.getByText('保存しました', { exact: true }).first()).toBeVisible()

    await page.goto('/')
    await expect(page.locator('meta[name="e2e-code"]')).toHaveAttribute('content', '1')
    await expect(page.locator('#e2e-body-end')).toHaveText('末尾のコード')
  } finally {
    await api.put('/api/v1/settings/site', { data: before })
  }
})
