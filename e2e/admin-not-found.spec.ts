import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'

test('存在しない URL はサイドバーを残したまま案内する', async ({ page }) => {
  await page.goto('/_admin/no-such-screen')
  await expect(page.getByRole('heading', { name: 'ページが見つかりません' })).toBeFocused()
  await expect(page.getByRole('navigation', { name: '管理メニュー' })).toBeVisible()
  await expect(page.getByText('Not Found', { exact: true })).toHaveCount(0)

  await page.getByRole('main').getByRole('link', { name: 'ダッシュボードへ' }).click()
  await expect(page).toHaveURL(/\/_admin\/?$/)
})

test('削除された投稿や不正な ID は一覧への戻り先を示す', async ({ page }) => {
  await page.goto('/_admin/posts/999999')
  await expect(page.getByRole('heading', { name: 'この投稿は見つかりません' })).toBeVisible()
  await expect(page.getByText(/一覧の「ゴミ箱」から元に戻せます/)).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: '投稿の一覧へ' }).click()
  await expect(page).toHaveURL(/\/_admin\/posts/)

  await page.goto('/_admin/pages/abc')
  await expect(page.getByRole('heading', { name: 'この固定ページは見つかりません' })).toBeVisible()
})

test('画面の読み込みに失敗してもナビゲーションは残り、再試行できる', async ({ page }) => {
  let failing = true
  await page.route(
    (url) => url.pathname === '/api/v1/redirects',
    (route) =>
      failing
        ? route.fulfill({
            status: 500,
            json: { error: { code: 'internal', message: 'Internal diagnostic text' } },
          })
        : route.continue(),
  )

  await page.goto('/_admin/redirects')
  await expect(page.getByRole('heading', { name: '画面を表示できませんでした' })).toBeFocused()
  await expect(page.getByText(/サーバーでエラーが発生しました/)).toBeVisible()
  await expect(page.getByText('Internal diagnostic text')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '管理メニュー' })).toBeVisible()

  failing = false
  await page.getByRole('button', { name: '再試行' }).click()
  await expect(page.getByRole('heading', { name: 'リダイレクト', level: 1 })).toBeVisible()
})
