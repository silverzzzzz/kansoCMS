import AxeBuilder from '@axe-core/playwright'
import { type APIRequestContext, expect, type Page } from '@playwright/test'
import { saveButton, test } from './editor-fixtures.ts'
import { E2E_PREFIX, uniqueSuffix } from './helpers.ts'

/**
 * The calendar (Phase 19): settings, the admin calendar, the body block and the
 * public page. Entries are titled `E2E …` and removed afterwards; the settings
 * are put back as they were.
 */
type Entry = { id: number; title: string; startDate: string }

/** Today where the browser is; the admin's "today". */
function today(): string {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

/**
 * Today in the site's time zone: the public calendar's "today". It differs
 * from the browser's when they are on different dates (CI runs in UTC, the
 * site in Asia/Tokyo, so from midnight to 9:00 in Japan).
 */
async function siteToday(api: APIRequestContext): Promise<string> {
  const { site } = (await (await api.get('/api/v1/settings')).json()) as {
    site: { timezone: string }
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: site.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

async function withCalendarSettings(api: APIRequestContext, run: () => Promise<void>) {
  const before = (await (await api.get('/api/v1/calendar')).json()).settings
  try {
    await run()
  } finally {
    await api.put('/api/v1/settings/calendar', { data: before })
    const month = today().slice(0, 7)
    const from = `${month}-01`
    const response = await api.get('/api/v1/calendar/entries', {
      params: { from: shift(from, -40), to: shift(from, 120) },
    })
    for (const entry of ((await response.json()) as { items: Entry[] }).items) {
      if (entry.title.startsWith('E2E')) await api.delete(`/api/v1/calendar/entries/${entry.id}`)
    }
  }
}

function shift(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() + days)
  return moved.toISOString().slice(0, 10)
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

test('設定でカレンダーを使うと、メニューに出て営業時間を保存できる', async ({ page, api }) => {
  await withCalendarSettings(api, async () => {
    await api.put('/api/v1/settings/calendar', { data: { enabled: false } })
    await page.goto('/_admin/settings')
    const nav = page.getByRole('navigation', { name: '管理メニュー' })
    await expect(nav.getByRole('link', { name: '設定' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'カレンダー' })).toHaveCount(0)

    await page
      .getByRole('navigation', { name: '設定の項目' })
      .getByRole('link', { name: 'カレンダー', exact: true })
      .click()
    const section = page.locator('form', {
      has: page.getByRole('heading', { name: 'カレンダー', level: 2 }),
    })
    await section.getByLabel('カレンダーを使う').check()
    await section.getByRole('combobox', { name: '週の始まり' }).selectOption('mon')
    await section.getByLabel('定休日').nth(2).check()
    await section.getByRole('button', { name: '木曜日に時間帯を追加' }).click()
    await section.getByLabel('木曜日の1つ目の開始').fill('11:00')
    await section.getByLabel('木曜日の1つ目の終了').fill('19:30')
    await section.getByRole('button', { name: 'カレンダーの設定を保存' }).click()
    await expect(section.getByText('保存しました', { exact: true }).first()).toBeVisible()

    const saved = (await (await api.get('/api/v1/calendar')).json()).settings
    expect(saved).toMatchObject({ enabled: true, weekStartsOn: 'mon' })
    // Monday first: the third row is Wednesday.
    expect(saved.hours.wed).toEqual({ closed: true, ranges: [] })
    expect(saved.hours.thu).toEqual({ closed: false, ranges: [{ start: '11:00', end: '19:30' }] })
    await expect(nav.getByRole('link', { name: 'カレンダー' })).toBeVisible()
    await expectNoSeriousViolations(page)
  })
})

test('管理画面のカレンダーで予定を追加・変更・削除できる', async ({ page, api }) => {
  await withCalendarSettings(api, async () => {
    await api.put('/api/v1/settings/calendar', {
      data: { enabled: true, hours: { thu: { ranges: [{ start: '10:00', end: '19:00' }] } } },
    })
    const title = `E2E 教室 ${uniqueSuffix()}`
    await page.goto('/_admin/calendar')
    await expect(page.getByRole('heading', { name: 'カレンダー', level: 1 })).toBeVisible()
    await expect(page.locator('td[aria-current="date"]')).toHaveCount(1)
    await expect(page.getByText('10:00–19:00').first()).toBeVisible()

    await page.getByRole('link', { name: '＋ 予定を追加' }).click()
    await expect(page.getByRole('heading', { name: '予定を追加' })).toBeVisible()
    await page.getByRole('textbox', { name: 'タイトル' }).fill(title)
    await page.getByLabel('終日').uncheck()
    await page.getByLabel('開始時刻').fill('18:00')
    await page.getByLabel('終了時刻 (任意)').fill('20:00')
    await page.getByRole('textbox', { name: '説明 (任意)' }).fill('持ち物は不要です。')
    await page.getByRole('button', { name: '保存' }).click()

    await expect(page).toHaveURL(/\/_admin\/calendar\?month=/)
    await expect(page.getByText('カレンダーに追加しました。')).toBeVisible()
    const link = page.locator('table').getByRole('link', { name: new RegExp(title) })
    await expect(link).toContainText('18:00')
    await expectNoSeriousViolations(page)

    await link.click()
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await page.getByRole('textbox', { name: 'タイトル' }).fill(`${title} 改`)
    await page.getByLabel('公開する').uncheck()
    await page.getByRole('button', { name: '保存' }).click()
    await expect(page.getByText('保存しました', { exact: true }).first()).toBeVisible()

    await page.getByRole('link', { name: '← カレンダー' }).click()
    await expect(
      page.locator('table').getByRole('link', { name: new RegExp(`${title} 改`) }),
    ).toContainText('(非公開)')

    await page
      .locator('table')
      .getByRole('link', { name: new RegExp(`${title} 改`) })
      .click()
    await page.getByRole('button', { name: 'その他の操作' }).click()
    await page.getByRole('button', { name: '予定を削除' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '削除する' }).click()
    await expect(page).toHaveURL(/\/_admin\/calendar\?month=/)
    await expect(page.getByText('カレンダーから削除しました。')).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0)
  })
})

test('本文にカレンダーを置くと、公開ページに月の表と予定が出る', async ({ page, api }) => {
  await withCalendarSettings(api, async () => {
    await api.put('/api/v1/settings/calendar', { data: { enabled: true } })
    const date = await siteToday(api)
    const title = `E2E 公開の催し ${uniqueSuffix()}`
    const created = await api.post('/api/v1/calendar/entries', {
      data: {
        kind: 'event',
        title,
        startDate: date,
        endDate: date,
        allDay: false,
        startTime: '14:00',
        url: '/about',
      },
    })
    expect(created.status(), await created.text()).toBe(201)
    await api.post('/api/v1/calendar/entries', {
      data: {
        kind: 'closed',
        title: 'E2E 臨時休業',
        startDate: shift(date, 1),
        endDate: shift(date, 1),
      },
    })

    // Put the block into a new page through the editor's insert menu.
    const slug = `${E2E_PREFIX}calendar-${uniqueSuffix()}`
    const response = await api.post('/api/v1/pages', {
      data: { title: 'E2E カレンダー', slug, status: 'published' },
    })
    const { item } = (await response.json()) as { item: { id: number } }
    await page.goto(`/_admin/pages/${item.id}`)
    await page.getByRole('textbox', { name: '本文', exact: true }).click()
    await page.getByRole('combobox', { name: '挿入', exact: true }).selectOption('calendar')
    await expect(page.getByRole('combobox', { name: '表示' })).toHaveValue('month')
    const save = page.waitForResponse(
      (res) => res.url().endsWith(`/api/v1/pages/${item.id}`) && res.request().method() === 'PATCH',
    )
    await saveButton(page).click()
    expect((await save).ok()).toBe(true)

    await page.goto(`/${slug}`)
    const calendar = page.locator('#kanso-calendar-1')
    await expect(calendar.locator('table')).toBeVisible()
    await expect(calendar.locator('td[aria-current="date"]')).toContainText(title)
    await expect(
      calendar.locator('td[aria-current="date"]').getByRole('link', { name: title }),
    ).toHaveAttribute('href', '/about')
    await expect(calendar.getByText('休み (E2E 臨時休業)').first()).toBeVisible()
    await expect(calendar.getByRole('heading', { name: 'この月の予定' })).toBeVisible()
    await expectNoSeriousViolations(page)

    await calendar.getByRole('link', { name: /次の月/ }).click()
    await expect(page).toHaveURL(/\?calendar=\d{4}-\d{2}#kanso-calendar-1$/)
    await expect(page.locator('#kanso-calendar-1 td[aria-current="date"]')).toHaveCount(0)

    // Narrow screens keep the table inside the page; the list carries the details.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/${slug}`)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await expect(page.locator('#kanso-calendar-1 .kanso-calendar__list')).toContainText(title)
  })
})

test('カレンダーを使わない設定では、公開ページにもメニューにも出ない', async ({ page, api }) => {
  await withCalendarSettings(api, async () => {
    await api.put('/api/v1/settings/calendar', { data: { enabled: false } })
    const slug = `${E2E_PREFIX}calendar-off-${uniqueSuffix()}`
    await api.post('/api/v1/pages', {
      data: {
        title: 'E2E カレンダーなし',
        slug,
        status: 'published',
        bodyJson: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'カレンダーの前' }] },
            { type: 'calendar', attrs: { view: 'month' } },
          ],
        },
      },
    })
    await page.goto(`/${slug}`)
    await expect(page.getByText('カレンダーの前')).toBeVisible()
    await expect(page.locator('.kanso-calendar')).toHaveCount(0)

    await page.goto('/_admin/')
    await expect(
      page
        .getByRole('navigation', { name: '管理メニュー' })
        .getByRole('link', { name: 'カレンダー' }),
    ).toHaveCount(0)
  })
})
