import AxeBuilder from '@axe-core/playwright'
import { type APIRequestContext, expect } from '@playwright/test'
import { saveButton, test } from './editor-fixtures.ts'
import { E2E_PREFIX, uniqueSuffix } from './helpers.ts'

/**
 * Booking marks on the calendar block (Phase 20 T124): in the editor, a month
 * table is told which booking form's places to mark; on the public page each
 * day carries ○△×－, and a free day leads to that form's times when the form
 * is on the same page. The calendar settings are put back afterwards; the
 * e2e-… form and page go in the usual cleanup.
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

test('本文のカレンダーに予約の空きを出し、空いている日から時間を選べる', async ({ page, api }) => {
  const suffix = uniqueSuffix()
  const formSlug = `${E2E_PREFIX}booking-calendar-${suffix}`
  const formName = `E2E 空きの表示 ${suffix}`
  const day = siteDate(3)

  await withCalendar(api, async () => {
    const created = await api.post('/api/v1/forms', {
      data: {
        slug: formSlug,
        name: formName,
        kind: 'booking',
        booking: { durationMinutes: 60, intervalMinutes: 60, leadHours: 0 },
        fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
      },
    })
    expect(created.status(), await created.text()).toBe(201)
    const slug = `${E2E_PREFIX}booking-calendar-page-${suffix}`
    const response = await api.post('/api/v1/pages', {
      data: {
        title: 'E2E 空きのカレンダー',
        slug,
        status: 'published',
        bodyJson: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'E2E 空いている日をどうぞ' }] },
            { type: 'form', attrs: { slug: formSlug } },
          ],
        },
      },
    })
    const { item } = (await response.json()) as { item: { id: number } }

    await test.step('choose the booking form for a month table in the editor', async () => {
      await page.goto(`/_admin/pages/${item.id}`)
      // The cursor in the paragraph, so the new block goes after it (not over the form).
      await page.getByText('E2E 空いている日をどうぞ').click()
      await page.getByRole('combobox', { name: '挿入', exact: true }).selectOption('calendar')
      const booking = page.getByRole('combobox', { name: '予約の空き' })
      await expect(booking).toHaveValue('')
      await booking.selectOption({ label: formName })
      // A list of upcoming entries has no places to mark.
      await page.getByRole('combobox', { name: '表示' }).selectOption('list')
      await expect(page.getByRole('combobox', { name: '予約の空き' })).toHaveCount(0)
      await page.getByRole('combobox', { name: '表示' }).selectOption('month')
      await expect(page.getByRole('combobox', { name: '予約の空き' })).toHaveValue(formSlug)
      const save = page.waitForResponse(
        (res) =>
          res.url().endsWith(`/api/v1/pages/${item.id}`) && res.request().method() === 'PATCH',
      )
      await saveButton(page).click()
      expect((await save).ok()).toBe(true)
    })

    await test.step('the public month table marks the days and leads to the times', async () => {
      await page.goto(`/${slug}?calendar=${day.slice(0, 7)}`)
      const calendar = page.locator('#kanso-calendar-1')
      await expect(calendar.locator('.kanso-calendar__legend')).toContainText('○ 空きあり')
      await expect(calendar.locator('.kanso-calendar__availability.is-open').first()).toBeVisible()
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const serious = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      )
      expect(serious.map((violation) => violation.id)).toEqual([])

      await calendar.locator(`a[href*="date=${day}"]`).click()
      await expect(page).toHaveURL(new RegExp(`booking=${formSlug}&date=${day}#kanso-booking-`))
      await expect(
        page.locator('.kanso-booking').getByRole('heading', { name: '時間を選んでください' }),
      ).toBeVisible()
    })
  })
})
