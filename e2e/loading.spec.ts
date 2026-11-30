import { expect, type Page } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/** Hold matching API responses until `release` is called. */
async function holdApi(page: Page, pathname: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) => url.pathname === pathname,
    async (route) => {
      await released
      await route.continue().catch(() => {})
    },
  )
  return release
}

test('時間のかかる画面の切り替えでは、読み込み中であることを示す', async ({ page }) => {
  await page.goto('/_admin/')
  await expect(page.getByRole('heading', { name: 'ダッシュボード', level: 1 })).toBeAttached()
  // The redirects screen always loads its list before it shows (not cached yet).
  const release = await holdApi(page, '/api/v1/redirects')

  await page
    .getByRole('navigation', { name: '管理メニュー' })
    .getByRole('link', { name: 'リダイレクト', exact: true })
    .click()
  await expect(page.getByRole('progressbar', { name: '読み込み中' })).toBeVisible()
  await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'true')

  release()
  await expect(page.getByRole('heading', { name: 'リダイレクト', level: 1 })).toBeVisible()
  await expect(page.getByRole('progressbar', { name: '読み込み中' })).toHaveCount(0)
  await expect(page.getByRole('main')).not.toHaveAttribute('aria-busy', 'true')
})

test('すぐ終わる切り替えでは何も出さない', async ({ page }) => {
  await page.goto('/_admin/')
  let shown = false
  await page.exposeFunction('progressShown', () => {
    shown = true
  })
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('[role=progressbar]'))
        (window as unknown as { progressShown: () => void }).progressShown()
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page
    .getByRole('navigation', { name: '管理メニュー' })
    .getByRole('link', { name: 'タグ', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'タグ', level: 1 })).toBeVisible()
  expect(shown).toBe(false)
})

test('タグの検索中は、前の一覧を薄く残して空の表示にしない', async ({ page, api }) => {
  const slug = `e2e-loading-${uniqueSuffix()}`
  const created = await api.post('/api/v1/tags', { data: { name: '読み込み確認', slug } })
  expect(created.status(), await created.text()).toBe(201)
  const tagId = ((await created.json()) as { item: { id: number } }).item.id
  try {
    await page.goto('/_admin/tags')
    const row = page.getByText('読み込み確認', { exact: true })
    await expect(row).toBeVisible()

    const release = await holdApi(page, '/api/v1/tags')
    await page.getByRole('textbox', { name: 'タグを検索' }).fill('存在しない名前')
    await page.getByRole('button', { name: '検索', exact: true }).click()
    const list = page.locator('[aria-busy="true"]')
    await expect(list).toBeVisible()
    await expect(row).toBeVisible()
    await expect(page.getByText('タグはありません。')).toHaveCount(0)

    release()
    await expect(page.getByText('タグはありません。')).toBeVisible()
    await expect(list).toHaveCount(0)
  } finally {
    await api.delete(`/api/v1/tags/${tagId}`)
  }
})
