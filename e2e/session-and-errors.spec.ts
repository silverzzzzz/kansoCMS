import { type APIRequestContext, expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { addVirtualAuthenticator, uniqueSuffix } from './helpers.ts'

type PasskeyList = { items: { id: number }[] }

async function createPost(api: APIRequestContext) {
  const type = await api.post('/api/v1/post-types', {
    data: { name: 'エラー表示', slug: `e2e-errors-${uniqueSuffix()}` },
  })
  expect(type.status(), await type.text()).toBe(201)
  const post = await api.post('/api/v1/posts', {
    data: {
      postTypeId: (await type.json()).item.id,
      title: 'エラー表示の確認',
      slug: `e2e-errors-${uniqueSuffix()}`,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '本文' }] }],
      },
    },
  })
  expect(post.status(), await post.text()).toBe(201)
  return ((await post.json()) as { item: { id: number } }).item.id
}

async function bodyText(api: APIRequestContext, id: number) {
  const response = await api.get(`/api/v1/posts/${id}`)
  return JSON.stringify((await response.json()).item.bodyJson)
}

test('ログインが切れても、パスキーでログインし直してそのまま保存できる', async ({ page, api }) => {
  await addVirtualAuthenticator(page)
  const before = ((await (await api.get('/api/v1/auth/passkeys')).json()) as PasskeyList).items
  try {
    await page.goto('/_admin/account')
    await page.getByRole('button', { name: 'パスキーを追加' }).click()
    await expect(page.getByText(/^パスキー「.+」を追加しました。$/)).toBeVisible()

    const id = await createPost(api)
    await page.goto(`/_admin/posts/${id}`)
    const body = page.locator('.ProseMirror')
    await body.locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type('ログイン切れのあとに書いた一文。')

    // The session cookie disappears, as when a session expires.
    await page.context().clearCookies()
    await page.keyboard.press('Control+s')

    const dialog = page.getByRole('dialog', { name: 'ログインの有効期限が切れました' })
    await expect(dialog).toBeVisible()
    await expect(page.getByText('Authentication required')).toHaveCount(0)
    await expect(
      page.getByRole('alert').filter({ hasText: 'ログインし直すと、続けて保存します。' }),
    ).toContainText('入力内容はこの端末にも一時保存されています。')

    await dialog.getByRole('button', { name: 'パスキーでログイン' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()
    expect(await bodyText(api, id)).toContain('ログイン切れのあとに書いた一文。')
  } finally {
    const after = ((await (await api.get('/api/v1/auth/passkeys')).json()) as PasskeyList).items
    for (const passkey of after.filter((item) => !before.some((old) => old.id === item.id))) {
      await api.delete(`/api/v1/auth/passkeys/${passkey.id}`)
    }
  }
})

test('通信できないときは日本語で知らせ、つながったら保存できる', async ({ page, api }) => {
  const id = await createPost(api)
  await page.goto(`/_admin/posts/${id}`)
  await page.locator('.ProseMirror p').last().click()
  await page.keyboard.press('End')
  await page.keyboard.type('オフラインで書いた一文。')

  await page.context().setOffline(true)
  await page.keyboard.press('Control+s')
  const alert = page.getByRole('alert').filter({ hasText: 'サーバーに接続できません' })
  await expect(alert).toContainText('接続が戻ったら、もう一度保存してください。')
  await expect(alert).toContainText('入力内容はこの端末にも一時保存されています。')
  await expect(page.getByText('Failed to fetch')).toHaveCount(0)

  await page.context().setOffline(false)
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()
  expect(await bodyText(api, id)).toContain('オフラインで書いた一文。')
})

test('タグのスラッグが重なると、スラッグ欄に日本語で示す', async ({ page, api }) => {
  const slug = `e2e-tag-${uniqueSuffix()}`
  const created = await api.post('/api/v1/tags', { data: { name: '既存のタグ', slug } })
  expect(created.status(), await created.text()).toBe(201)
  const tagId = ((await created.json()) as { item: { id: number } }).item.id
  try {
    await page.goto('/_admin/tags')
    await page.getByLabel('名前', { exact: true }).fill('新しいタグ')
    await page.getByLabel('スラッグ', { exact: true }).fill(slug)
    await page.getByRole('button', { name: '追加', exact: true }).click()
    const slugInput = page.getByLabel('スラッグ', { exact: true })
    await expect(slugInput).toHaveAttribute('aria-invalid', 'true')
    await expect(
      page.getByText('このスラッグは使われています。別のスラッグを入力してください。'),
    ).toBeVisible()
    await expect(page.getByText('Tag slug already exists')).toHaveCount(0)
  } finally {
    await api.delete(`/api/v1/tags/${tagId}`)
  }
})
