import { expect, test } from '@playwright/test'

test('接続エラーからキーボードで同じ画面を再試行できる', async ({ page }) => {
  const path = '/_admin/login?redirect=%2F_admin%2Fpages'
  let connected = false
  await page.route('**/api/v1/setup', (route) =>
    connected ? route.fulfill({ json: { needed: false, token: 'off' } }) : route.abort('failed'),
  )

  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'サーバーに接続できません' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '再試行' })).toBeFocused()

  connected = true
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '管理画面にログイン' })).toBeVisible()
  await expect(page).toHaveURL(path)
})

test('サーバーエラーには内部のエラー文を表示しない', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.route('**/api/v1/setup', (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: 'internal', message: 'Internal diagnostic text' } },
    }),
  )

  await page.goto('/_admin/login')
  await expect(page.getByRole('heading', { name: '画面を表示できませんでした' })).toBeVisible()
  await expect(page.getByRole('button', { name: '再試行' })).toBeInViewport()
  await expect(page.getByText('Internal diagnostic text')).toHaveCount(0)
})
