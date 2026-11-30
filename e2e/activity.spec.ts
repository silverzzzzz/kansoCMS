import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('アクティビティは記事名と種類で示し、対象へ移動できる', async ({ page, api }) => {
  const suffix = uniqueSuffix()
  const pageTitle = `E2E 活動 ページ ${suffix}`
  const created = await api.post('/api/v1/pages', {
    data: { title: pageTitle, slug: `e2e-activity-${suffix}`, status: 'draft' },
  })
  expect(created.status(), await created.text()).toBe(201)
  const pageId = ((await created.json()) as { item: { id: number } }).item.id

  const trashTitle = `E2E 活動 ゴミ箱 ${suffix}`
  const trashed = await api.post('/api/v1/pages', {
    data: { title: trashTitle, slug: `e2e-activity-trash-${suffix}`, status: 'draft' },
  })
  const trashedId = ((await trashed.json()) as { item: { id: number } }).item.id
  expect((await api.delete(`/api/v1/pages/${trashedId}`)).status()).toBe(200)

  await page.goto('/_admin/activity')
  const trashRow = page
    .getByRole('listitem')
    .filter({ hasText: `固定ページ「${trashTitle}」をゴミ箱へ移動` })
  await expect(trashRow).toBeVisible()
  await expect(trashRow.getByRole('link', { name: '固定ページ (ゴミ箱)' })).toBeVisible()
  await expect(page.getByText(`#${trashedId}`)).toHaveCount(0)

  const createRow = page
    .getByRole('listitem')
    .filter({ hasText: pageTitle })
    .filter({ hasText: '作成' })
  await createRow.getByRole('link', { name: '固定ページ', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/_admin/pages/${pageId}$`))
})

test('スマホ幅でも 1 件ずつ読める高さに収まる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/_admin/activity')
  const rows = page.getByRole('listitem')
  await expect(rows.first()).toBeVisible()
  // The summary uses the row's width (the old table squeezed it into a narrow column).
  const ratios = await rows.evaluateAll((items) =>
    items.slice(0, 20).map((item) => {
      const summary = item.querySelector('p') as HTMLElement
      return summary.getBoundingClientRect().width / item.getBoundingClientRect().width
    }),
  )
  expect(Math.min(...ratios)).toBeGreaterThan(0.7)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
