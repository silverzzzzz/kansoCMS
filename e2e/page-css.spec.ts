import { expect } from '@playwright/test'
import { saveButton, test } from './editor-fixtures.ts'
import { E2E_PREFIX, uniqueSuffix } from './helpers.ts'

/**
 * Per-page CSS: an administrator writes it in the page editor, and it styles
 * that public page only. The e2e-… pages go in the usual cleanup.
 */
test('固定ページに「このページの CSS」を書くと、そのページにだけ効く', async ({ page, api }) => {
  const suffix = uniqueSuffix()
  const create = async (slug: string) => {
    const response = await api.post('/api/v1/pages', {
      data: { title: `E2E CSS ${suffix}`, slug, status: 'published' },
    })
    expect(response.status(), await response.text()).toBe(201)
    return ((await response.json()) as { item: { id: number } }).item.id
  }
  const styled = `${E2E_PREFIX}css-${suffix}`
  const plain = `${E2E_PREFIX}css-plain-${suffix}`
  const id = await create(styled)
  await create(plain)

  await page.goto(`/_admin/pages/${id}`)
  await page.getByText('このページの CSS').click()
  await page.getByLabel('CSS', { exact: true }).fill('article.page h1 { color: rgb(200, 0, 0); }')
  const save = page.waitForResponse(
    (res) => res.url().endsWith(`/api/v1/pages/${id}`) && res.request().method() === 'PATCH',
  )
  await saveButton(page).click()
  expect((await save).ok()).toBe(true)

  const color = async (slug: string) => {
    await page.goto(`/${slug}`)
    return page
      .getByRole('heading', { level: 1, name: `E2E CSS ${suffix}` })
      .evaluate((element) => getComputedStyle(element).color)
  }
  expect(await color(styled)).toBe('rgb(200, 0, 0)')
  expect(await color(plain)).not.toBe('rgb(200, 0, 0)')

  // Opening the page again shows what was saved.
  await page.goto(`/_admin/pages/${id}`)
  await expect(page.getByLabel('CSS', { exact: true })).toHaveValue(
    'article.page h1 { color: rgb(200, 0, 0); }',
  )
})
