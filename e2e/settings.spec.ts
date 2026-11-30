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
