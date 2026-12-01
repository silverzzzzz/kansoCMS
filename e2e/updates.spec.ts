import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'
import { test } from './editor-fixtures.ts'

/**
 * The update notice (Phase 18). The admin only shows what the API returns, so
 * these tests answer `/api/v1/updates` themselves: no test makes the Worker
 * ask GitHub.
 */
const NOTES = 'https://github.com/example/kanso/blob/HEAD/CHANGELOG.md'

function release(version: string, extra: Record<string, unknown> = {}) {
  return {
    version,
    date: '2026-12-20',
    summary: `${version} の要点です。`,
    security: false,
    migrations: false,
    breaking: false,
    notesUrl: `${NOTES}#v${version.replaceAll('.', '')}`,
    ...extra,
  }
}

function view(extra: Record<string, unknown> = {}) {
  return {
    current: '0.1.0',
    repository: 'example/kanso',
    checkedAt: '2026-12-21T18:03:00.000Z',
    attemptedAt: '2026-12-21T18:03:00.000Z',
    failed: false,
    releases: [],
    security: false,
    migrations: false,
    breaking: false,
    guideUrl: 'https://github.com/example/kanso/blob/HEAD/docs/deploy.md#update',
    ...extra,
  }
}

/** Answers the updates API; returns how often a check was asked for. */
async function mockUpdates(page: Page, stored: unknown, afterCheck: unknown = stored) {
  const calls = { check: 0 }
  await page.route(
    (url) => url.pathname === '/api/v1/updates',
    (route) => route.fulfill({ json: stored }),
  )
  await page.route(
    (url) => url.pathname === '/api/v1/updates/check',
    (route) => {
      calls.check += 1
      return route.fulfill({ json: afterCheck })
    },
  )
  return calls
}

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const serious = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({ rule: violation.id, targets: violation.nodes.map((n) => n.target) }))
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([])
}

test('新しいバージョンがあると、ダッシュボードの通知から設定の詳細へ進める', async ({ page }) => {
  await mockUpdates(
    page,
    view({
      releases: [release('0.3.0', { security: true, migrations: true }), release('0.2.0')],
      security: true,
      migrations: true,
    }),
  )

  await page.goto('/_admin/')
  const notice = page.getByRole('region', { name: '新しいバージョン 0.3.0 があります' })
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('このサイトは 0.1.0 で、2 つ前のバージョンです。')
  await expect(notice).toContainText(
    'セキュリティの修正が含まれるため、早めの更新をおすすめします。',
  )
  await expect(notice).toContainText('0.3.0 の内容: 0.3.0 の要点です。')
  await expect(notice.getByText('セキュリティ', { exact: true })).toBeVisible()
  await expect(notice.getByText('DB の更新', { exact: true })).toBeVisible()
  await expect(notice.getByText('要確認', { exact: true })).toHaveCount(0)
  const notes = notice.getByRole('link', { name: 'リリースノート' })
  await expect(notes).toHaveAttribute('href', `${NOTES}#v030`)
  await expect(notes).toHaveAttribute('target', '_blank')
  await expect(notes).toHaveAttribute('rel', 'noreferrer')
  await expect(notice.getByRole('link', { name: '更新の手順' })).toHaveAttribute(
    'href',
    'https://github.com/example/kanso/blob/HEAD/docs/deploy.md#update',
  )
  await expectNoSeriousViolations(page)

  await notice.getByRole('link', { name: '詳しく見る' }).click()
  await expect(page).toHaveURL(/\/_admin\/settings#updates-settings$/)
  const heading = page.getByRole('heading', { name: '更新', exact: true, level: 2 })
  await expect(heading).toBeInViewport()
  const section = page.locator('section', { has: heading })
  await expect(section.getByText('このサイトのバージョン')).toBeVisible()
  await expect(section.getByRole('listitem')).toHaveCount(2)
  await expect(section.getByRole('link', { name: '0.2.0 のリリースノート' })).toHaveAttribute(
    'href',
    `${NOTES}#v020`,
  )
  await expect(section).toContainText('GitHub の example/kanso で公開されているリリースの一覧')
  await expect(section).toContainText('このサイトの内容や利用者の情報は送りません')
  await expectNoSeriousViolations(page)

  // The list of links at the top of the settings page leads here as well.
  await page
    .getByRole('navigation', { name: '設定の項目' })
    .getByRole('link', { name: '更新' })
    .click()
  await expect(heading).toBeInViewport()
})

test('最新のときは通知を出さず、設定から確認し直せる', async ({ page }) => {
  const calls = await mockUpdates(
    page,
    view(),
    view({ releases: [release('0.2.0', { breaking: true })], breaking: true }),
  )

  await page.goto('/_admin/')
  await expect(page.getByRole('region', { name: '下書き' })).toBeVisible()
  await expect(page.getByRole('region', { name: /新しいバージョン/ })).toHaveCount(0)

  await page.goto('/_admin/settings')
  const section = page.locator('section', {
    has: page.getByRole('heading', { name: '更新', exact: true, level: 2 }),
  })
  await expect(section).toContainText('このサイトが最新です')
  await expect(section.getByRole('listitem')).toHaveCount(0)

  await section.getByRole('button', { name: '今すぐ確認' }).click()
  await expect(section.getByRole('link', { name: '0.2.0 のリリースノート' })).toBeVisible()
  await expect(section.getByText('要確認', { exact: true }).first()).toBeVisible()
  expect(calls.check).toBe(1)
})

test('確認に失敗しているときは、前回の結果とともにそう伝える', async ({ page }) => {
  await mockUpdates(
    page,
    view({
      failed: true,
      attemptedAt: '2026-12-22T18:01:00.000Z',
      releases: [release('0.2.0')],
    }),
  )

  await page.goto('/_admin/settings')
  const section = page.locator('section', {
    has: page.getByRole('heading', { name: '更新', exact: true, level: 2 }),
  })
  await expect(section).toContainText(
    'は失敗しました。表示しているのは、最後に確認できたときの内容です。',
  )
  await expect(section.getByRole('link', { name: '0.2.0 のリリースノート' })).toBeVisible()
})

test('確認を止めているときは、バージョンと再開の方法だけを出す', async ({ page }) => {
  await mockUpdates(
    page,
    view({ repository: null, checkedAt: null, attemptedAt: null, guideUrl: null }),
  )

  await page.goto('/_admin/')
  await expect(page.getByRole('region', { name: '下書き' })).toBeVisible()
  await expect(page.getByRole('region', { name: /新しいバージョン/ })).toHaveCount(0)

  await page.goto('/_admin/settings')
  const section = page.locator('section', {
    has: page.getByRole('heading', { name: '更新', exact: true, level: 2 }),
  })
  await expect(section).toContainText('新しいバージョンの確認は止めてあります。')
  await expect(section.getByText('0.1.0', { exact: true })).toBeVisible()
  await expect(section.getByRole('button', { name: '今すぐ確認' })).toHaveCount(0)
  await expect(section.getByText('最新のバージョン')).toHaveCount(0)
})

test('サーバーは、確認していない状態でもバージョンを返す', async ({ api }) => {
  // The real API, without asking for a check: nothing here reaches GitHub.
  const response = await api.get('/api/v1/updates')
  expect(response.status(), await response.text()).toBe(200)
  const body = (await response.json()) as { current: string; releases: unknown[] }
  expect(body.current).toMatch(/^\d+\.\d+\.\d+$/)
  expect(Array.isArray(body.releases)).toBe(true)
  const health = (await (await api.get('/api/v1/health')).json()) as Record<string, unknown>
  expect(health.version).toBeUndefined()
})
