import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('ダッシュボードに下書き・公開予定・最近の変更と新規作成の入口がある', async ({
  page,
  api,
}) => {
  const draftTitle = `E2E 下書き ${uniqueSuffix()}`
  const draft = await api.post('/api/v1/pages', {
    data: { title: draftTitle, slug: `e2e-dash-draft-${uniqueSuffix()}`, status: 'draft' },
  })
  expect(draft.status(), await draft.text()).toBe(201)
  const draftId = ((await draft.json()) as { item: { id: number } }).item.id
  const laterTitle = `E2E 予約 ${uniqueSuffix()}`
  const later = await api.post('/api/v1/pages', {
    data: {
      title: laterTitle,
      slug: `e2e-dash-later-${uniqueSuffix()}`,
      status: 'published',
      publishedAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    },
  })
  expect(later.status(), await later.text()).toBe(201)

  await page.goto('/_admin/')
  const drafts = page.getByRole('region', { name: '下書き' })
  await expect(drafts.getByRole('link', { name: draftTitle })).toBeVisible()
  await expect(page.getByRole('region', { name: '公開予定' }).getByText(laterTitle)).toBeVisible()
  await expect(page.getByRole('region', { name: '最近の変更' })).toContainText(draftTitle)
  await expect(page.getByRole('link', { name: '＋ 固定ページを作る' })).toBeVisible()

  await drafts.getByRole('link', { name: draftTitle }).click()
  await expect(page).toHaveURL(new RegExp(`/_admin/pages/${draftId}$`))
})
