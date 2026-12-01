import { type APIRequestContext, expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/**
 * Booking on the public page without JavaScript (Phase 20 T121): a date, a
 * time, the visitor's details, the confirmation, then the booking's own page
 * with its number, where the visitor cancels it. The calendar settings are
 * put back afterwards; the e2e-… form (and so its bookings) and page go in
 * the usual cleanup.
 */

/** A date `days` ahead on the site's clock (Asia/Tokyo by default). */
function siteDate(days: number): string {
  const tokyo = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const moved = new Date(`${tokyo}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() + days)
  return moved.toISOString().slice(0, 10)
}

async function withCalendar(api: APIRequestContext, run: () => Promise<void>) {
  const before = (await (await api.get('/api/v1/calendar')).json()).settings
  const open = { closed: false, ranges: [{ start: '10:00', end: '12:00' }] }
  const hours = Object.fromEntries(
    ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, open]),
  )
  try {
    const saved = await api.put('/api/v1/settings/calendar', {
      data: { ...before, enabled: true, hours },
    })
    expect(saved.status(), await saved.text()).toBe(200)
    await run()
  } finally {
    await api.put('/api/v1/settings/calendar', { data: before })
  }
}

test('公開ページで日付と時間を選んで予約し、予約のページから取り消せる (JavaScript なし)', async ({
  browser,
  api,
}, testInfo) => {
  const suffix = uniqueSuffix()
  const slug = `e2e-booking-${suffix}`
  const day = siteDate(3)

  await withCalendar(api, async () => {
    const created = await api.post('/api/v1/forms', {
      data: {
        slug,
        name: `E2E 予約 ${suffix}`,
        kind: 'booking',
        booking: {
          mode: 'slot',
          durationMinutes: 60,
          intervalMinutes: 60,
          capacity: 1,
          leadHours: 0,
        },
        fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
      },
    })
    expect(created.status(), await created.text()).toBe(201)
    const formId = ((await created.json()) as { item: { id: number } }).item.id
    const pagePath = `e2e-booking-page-${suffix}`
    const pageResponse = await api.post('/api/v1/pages', {
      data: {
        title: 'E2E 予約のページ',
        slug: pagePath,
        status: 'published',
        bodyJson: { type: 'doc', content: [{ type: 'form', attrs: { slug } }] },
      },
    })
    expect(pageResponse.status(), await pageResponse.text()).toBe(201)

    const baseURL = testInfo.project.use.baseURL
    if (typeof baseURL !== 'string') throw new Error('Playwright baseURL is not configured')
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL })
    const visitor = await context.newPage()
    try {
      await test.step('choose a date and a time', async () => {
        await visitor.goto(`/${pagePath}`)
        const booking = visitor.locator('.kanso-booking')
        await expect(booking.getByRole('heading', { name: '日付を選んでください' })).toBeVisible()
        // Three days ahead may fall in the next month.
        const dateLink = booking.locator(`a[href*="date=${day}"]`)
        if ((await dateLink.count()) === 0)
          await booking.getByRole('link', { name: /次の月/ }).click()
        await expect(
          booking.locator('td.is-open', { hasText: String(Number(day.slice(8))) }).first(),
        ).toBeVisible()
        await booking.locator(`a[href*="date=${day}"]`).click()
        await expect(booking.getByRole('heading', { name: '時間を選んでください' })).toBeVisible()
        await booking.getByRole('link', { name: /10:00 – 11:00/ }).click()
      })

      await test.step('fill in, confirm and book', async () => {
        const booking = visitor.locator('.kanso-booking')
        await expect(booking.getByRole('heading', { name: 'お客さまの情報' })).toBeVisible()
        await expect(booking.locator('.kanso-booking__summary')).toContainText('10:00 – 11:00')
        await booking.getByLabel(/^お名前/).fill('E2E 山田')
        await booking.getByRole('button', { name: '確認画面へ進む' }).click()
        await expect(booking.getByRole('heading', { name: '予約内容の確認' })).toBeVisible()
        await expect(booking.locator('.kanso-booking__summary').last()).toContainText('E2E 山田')
        await booking.getByRole('button', { name: 'この内容で予約する' }).click()

        await expect(visitor).toHaveURL(/\/_booking\/[A-Za-z0-9_-]{43}\?done$/)
        await expect(visitor.getByRole('heading', { name: '予約が確定しました' })).toBeVisible()
        await expect(visitor.locator('.kanso-booking__summary')).toContainText('確定')
      })

      await test.step('the slot is full for the next visitor', async () => {
        const other = await context.newPage()
        await other.goto(`/${pagePath}?booking=${slug}&date=${day}`)
        await expect(other.locator('.kanso-booking__option.is-full')).toContainText('10:00 – 11:00')
        await other.close()
      })

      await test.step('cancel from the booking page', async () => {
        await visitor.getByRole('button', { name: '予約を取り消す' }).click()
        await expect(visitor).toHaveURL(/\?cancelled$/)
        await expect(visitor.getByRole('status')).toHaveText('予約を取り消しました。')
        await expect(visitor.locator('.kanso-booking__summary')).toContainText('取り消し済み')
        await expect(visitor.getByRole('button', { name: '予約を取り消す' })).toHaveCount(0)
      })
    } finally {
      await context.close()
    }

    const list = await api.get(`/api/v1/forms/${formId}/submissions`)
    const items = ((await list.json()) as { items: { dataJson: unknown }[] }).items
    expect(items.map((item) => item.dataJson)).toEqual([{ name: 'E2E 山田' }])
  })
})
