import { expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

test('項目の多いフォームは折りたたまれ、開いて編集できる', async ({ page, api }) => {
  const slug = `e2e-fold-${uniqueSuffix()}`
  const created = await api.post('/api/v1/forms', {
    data: {
      slug,
      name: '折りたたみ',
      fields: ['name', 'email', 'company', 'message'].map((name) => ({
        type: 'text',
        name,
        label: `項目 ${name}`,
      })),
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const id = ((await created.json()) as { item: { id: number } }).item.id

  await page.goto(`/_admin/forms/${id}`)
  await expect(page.getByText('項目 company', { exact: true })).toBeVisible()
  const toggle = page.getByRole('button', { name: '編集', exact: true }).nth(2)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(page.getByRole('button', { name: '閉じる', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await page.getByRole('textbox', { name: 'ラベル' }).fill('会社名')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('保存しました', { exact: true })).toBeVisible()
  const saved = (await (await api.get(`/api/v1/forms/${id}`)).json()).item
  expect(saved.fieldsJson[2].label).toBe('会社名')
})

test('メニューのリンク先に固定ページの候補が出る', async ({ page, api }) => {
  const slug = `e2e-menu-link-${uniqueSuffix()}`
  const created = await api.post('/api/v1/pages', { data: { title: 'リンク候補', slug } })
  expect(created.status(), await created.text()).toBe(201)
  await page.goto('/_admin/menus/new')
  await expect(page.locator(`datalist option[value="/${slug}"]`)).toHaveAttribute(
    'label',
    'リンク候補',
  )
})

test('日本語だけのタグ名には仮のスラッグが入る', async ({ page }) => {
  await page.goto('/_admin/tags')
  await page.getByLabel('名前', { exact: true }).fill('お知らせ')
  await expect(page.getByLabel('スラッグ', { exact: true })).toHaveValue(/^tag-[a-f0-9]{8}$/)
})

test('最初の Tab で本文へ移動するリンクが出て、チェックボックスは押しやすい大きさ', async ({
  page,
}) => {
  await page.goto('/_admin/settings')
  await expect(page.getByRole('heading', { name: '設定', level: 1 })).toBeVisible()
  await page.locator('body').focus()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: '本文へ移動' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await skip.press('Enter')
  await expect(page.locator('#main-content')).toBeFocused()

  const box = await page.getByRole('checkbox').first().boundingBox()
  expect(box?.width).toBeGreaterThanOrEqual(18)
})
