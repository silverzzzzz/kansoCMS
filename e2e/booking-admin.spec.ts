import { type APIRequestContext, expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/**
 * Bookings in the admin (Phase 20 T122): a booking that waits for the shop
 * shows on the dashboard, is confirmed from its page, appears in the list,
 * the month view and the CSV, and is cancelled. The calendar settings are put
 * back afterwards; the e2e-… form (with its bookings) and page go in the
 * usual cleanup.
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
    await api.put('/api/v1/settings/calendar', { data: { ...before, enabled: true, hours } })
    await run()
  } finally {
    await api.put('/api/v1/settings/calendar', { data: before })
  }
}

test('確認待ちの予約をダッシュボードから開いて確定し、一覧・カレンダー・CSV で見て取り消せる', async ({
  page,
  api,
  playwright,
}, testInfo) => {
  const suffix = uniqueSuffix()
  const slug = `e2e-booking-admin-${suffix}`
  const customer = `E2E 予約者 ${suffix}`
  const day = siteDate(2)

  await withCalendar(api, async () => {
    const created = await api.post('/api/v1/forms', {
      data: {
        slug,
        name: `E2E 承認制 ${suffix}`,
        kind: 'booking',
        booking: { durationMinutes: 60, intervalMinutes: 60, leadHours: 0, approval: 'manual' },
        fields: [
          { type: 'text', name: 'name', label: 'お名前', required: true },
          { type: 'textarea', name: 'note', label: 'ご要望' },
        ],
      },
    })
    expect(created.status(), await created.text()).toBe(201)
    const pagePath = `e2e-booking-admin-page-${suffix}`
    await api.post('/api/v1/pages', {
      data: {
        title: 'E2E 承認制の予約',
        slug: pagePath,
        status: 'published',
        bodyJson: { type: 'doc', content: [{ type: 'form', attrs: { slug } }] },
      },
    })

    await test.step('a visitor books (as the page form would post it)', async () => {
      const baseURL = testInfo.project.use.baseURL as string
      const visitor = await playwright.request.newContext({
        baseURL,
        // Its own address, so other specs' form posts do not share its rate limit.
        extraHTTPHeaders: { origin: baseURL, 'cf-connecting-ip': '198.51.100.22' },
      })
      const response = await visitor.post(`/${pagePath}`, {
        form: {
          _form: slug,
          _step: 'book',
          _date: day,
          _time: '10:00',
          name: customer,
          note: '窓際の席を希望します',
        },
        maxRedirects: 0,
      })
      expect(response.status()).toBe(303)
      await visitor.dispose()
    })

    await test.step('the dashboard lists it; confirm it on its page', async () => {
      await page.goto('/_admin/')
      const upcoming = page.getByRole('region', { name: '近い予約' })
      await expect(upcoming).toContainText('確認待ち')
      await upcoming.getByRole('link', { name: customer }).click()
      await expect(
        page.getByRole('heading', { level: 1, name: /^予約 [2-9A-Z]{8}$/ }),
      ).toBeVisible()
      await expect(page.getByText('窓際の席を希望します')).toBeVisible()
      await page.getByRole('button', { name: '確定する' }).click()
      await expect(page.getByText('予約を確定しました。').first()).toBeVisible()
      await expect(page.getByRole('region', { name: '予約の内容' })).toContainText('確定')
      await expect(page.getByRole('button', { name: '確定する' })).toHaveCount(0)
    })

    const code = (await page.getByRole('heading', { level: 1 }).textContent())?.slice(3) ?? ''

    await test.step('the list, the month view and the CSV show it', async () => {
      await page.getByRole('link', { name: '← 予約' }).click()
      await page.goto(`/_admin/bookings?month=${day.slice(0, 7)}`)
      const row = page.getByRole('row', { name: new RegExp(customer) })
      await expect(row).toContainText('10:00–11:00')
      await expect(row).toContainText('確定')
      await page
        .getByRole('navigation', { name: '表示の形' })
        .getByRole('link', { name: 'カレンダー' })
        .click()
      await expect(page.getByRole('table').getByRole('link', { name: customer })).toBeVisible()

      const csv = await api.get(`/api/v1/bookings/export.csv?from=${day}&to=${day}`)
      expect(await csv.text()).toContain(
        `${code},confirmed,E2E 承認制 ${suffix},${day},${day},10:00,11:00`,
      )
    })

    await test.step('cancel it', async () => {
      await page.getByRole('table').getByRole('link', { name: customer }).click()
      await page.getByRole('button', { name: '予約を取り消す' }).click()
      await page.getByRole('dialog').getByRole('button', { name: '取り消す' }).click()
      await expect(page.getByRole('region', { name: '予約の内容' })).toContainText('取り消し')
      await expect(page.getByRole('button', { name: '予約を取り消す' })).toHaveCount(0)
    })
  })
})
