import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('一覧は状態をラベルで示し、行のどこを押しても開ける。スマホでは横にはみ出さない', async ({
  page,
  api,
}) => {
  const title = `E2E 一覧 ${uniqueSuffix()}`
  const created = await api.post('/api/v1/pages', {
    data: { title, slug: `e2e-list-${uniqueSuffix()}`, status: 'published' },
  })
  expect(created.status(), await created.text()).toBe(201)
  const id = ((await created.json()) as { item: { id: number } }).item.id

  await page.goto('/_admin/pages')
  const row = page.getByRole('row').filter({ hasText: title })
  await expect(row.getByText('公開中', { exact: true }).filter({ visible: true })).toHaveCount(1)
  // Away from the title, near the row's right edge: the title link covers the whole row.
  const box = await row.boundingBox()
  await row.click({ position: { x: (box?.width ?? 0) - 24, y: (box?.height ?? 0) / 2 } })
  await expect(page).toHaveURL(new RegExp(`/_admin/pages/${id}$`))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/_admin/pages')
  const phoneRow = page.getByRole('row').filter({ hasText: title })
  await expect(phoneRow.getByText('公開中', { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const overflow = await page.locator('table').evaluate((table) => {
    const box = table.parentElement as HTMLElement
    return box.scrollWidth - box.clientWidth
  })
  expect(overflow).toBeLessThanOrEqual(1)
})
