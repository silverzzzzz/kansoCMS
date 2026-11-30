import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/** A valid 1×1 PNG. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('編集画面からゴミ箱へ移したら、通知から元に戻して開ける', async ({ page, api }) => {
  const title = `E2E 通知 ${uniqueSuffix()}`
  const created = await api.post('/api/v1/pages', {
    data: { title, slug: `e2e-notice-${uniqueSuffix()}`, status: 'draft' },
  })
  expect(created.status(), await created.text()).toBe(201)
  const id = ((await created.json()) as { item: { id: number } }).item.id

  await page.goto(`/_admin/pages/${id}`)
  await page
    .getByRole('button', { name: /その他の操作/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'ゴミ箱へ移動', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'ゴミ箱へ移動', exact: true }).click()
  await expect(page).toHaveURL(/\/_admin\/pages\/?$/)

  const notices = page.getByRole('status').filter({ hasText: 'ゴミ箱へ移動しました' })
  await expect(notices).toContainText(`「${title}」をゴミ箱へ移動しました。`)
  await notices.getByRole('button', { name: '元に戻す' }).click()
  await expect(page.getByRole('status').filter({ hasText: '元に戻しました。' })).toBeVisible()
  expect((await api.get(`/api/v1/pages/${id}`)).status()).toBe(200)

  await page.getByRole('button', { name: '開く' }).click()
  await expect(page).toHaveURL(new RegExp(`/_admin/pages/${id}$`))
})

test('アップロード中は進み具合を出し、終わったら代替テキストを促す', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/_admin/media')
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) => url.pathname === '/api/v1/media',
    async (route) => {
      if (route.request().method() === 'POST') await held
      await route.continue().catch(() => {})
    },
  )

  const filename = `e2e-notice-${uniqueSuffix()}.png`
  // Build the file in the page: the e2e program has no Node types (no Buffer).
  await page.locator('input[type=file]').evaluate(
    (input: HTMLInputElement, file) => {
      const bytes = Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0))
      const transfer = new DataTransfer()
      transfer.items.add(new File([bytes], file.name, { type: 'image/png' }))
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    },
    { name: filename, data: PNG_BASE64 },
  )
  await expect(page.getByRole('progressbar', { name: 'アップロードの進み具合' })).toBeVisible()
  await expect(page.getByText(/アップロード中 1 \/ 1/)).toBeVisible()

  release()
  await expect(
    page.getByRole('status').filter({ hasText: '1 件アップロードしました。' }),
  ).toContainText('代替テキストを編集')
  const card = page.locator('article').filter({ hasText: filename })
  await expect(card.getByText('代替テキストがありません')).toBeVisible()

  await card.getByRole('button', { name: /その他の操作/ }).click()
  // The system clipboard depends on the OS and window focus; replace it with a stub.
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { value: async () => {} })
  })
  await card.getByRole('button', { name: 'URL コピー' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'URL をコピーしました。' })).toBeVisible()
})
