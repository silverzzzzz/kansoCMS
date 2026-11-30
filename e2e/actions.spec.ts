import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('一覧の削除は「…」から行い、確認のあとに通知する', async ({ page, api }) => {
  const name = `E2E 操作 ${uniqueSuffix()}`
  const created = await api.post('/api/v1/tags', {
    data: { name, slug: `e2e-actions-${uniqueSuffix()}` },
  })
  expect(created.status(), await created.text()).toBe(201)

  await page.goto('/_admin/tags')
  const row = page.locator('div', { hasText: name }).filter({
    has: page.getByRole('button', { name: '編集', exact: true }),
  })
  await expect(row.last()).toBeVisible()
  await expect(row.last().getByRole('button', { name: '削除', exact: true })).toBeHidden()

  await row
    .last()
    .getByRole('button', { name: `${name} のその他の操作` })
    .click()
  await row.last().getByRole('button', { name: '削除', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '削除', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'タグを削除しました。' })).toBeVisible()
  await expect(page.getByText(name, { exact: true })).toHaveCount(0)
})
