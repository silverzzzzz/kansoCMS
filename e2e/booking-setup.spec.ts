import { type APIRequestContext, expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { uniqueSuffix } from './helpers.ts'

/**
 * Setting bookings up in the admin (Phase 20 T119/T125): staff with their own
 * hours, a booking form whose visitors choose staff, and a calendar event that
 * takes bookings through a form for events. The calendar switch is put back
 * and everything named `E2E …` / `e2e-…` is removed afterwards.
 */
type Staff = { id: number; name: string; hours: Record<string, unknown> | null }
type Form = { id: number; slug: string; kind: string; bookingJson: Record<string, unknown> | null }

/** Today where the browser is; the day a new calendar entry starts on. */
function today(): string {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

async function withBookings(api: APIRequestContext, run: () => Promise<void>) {
  const before = (await (await api.get('/api/v1/calendar')).json()).settings
  try {
    await api.put('/api/v1/settings/calendar', { data: { ...before, enabled: true } })
    await run()
  } finally {
    await api.put('/api/v1/settings/calendar', { data: before })
    const staff = (await (await api.get('/api/v1/staff')).json()) as { items: Staff[] }
    for (const member of staff.items.filter((item) => item.name.startsWith('E2E'))) {
      await api.delete(`/api/v1/staff/${member.id}`)
    }
    // Forms named e2e-… go in cleanupE2E; events are removed with their test.
  }
}

test('担当者を登録し、担当者を選ぶ予約フォームとイベントの予約を設定できる', async ({
  page,
  api,
}) => {
  const suffix = uniqueSuffix()
  const staffName = `E2E 佐藤 ${suffix}`

  await withBookings(api, async () => {
    await test.step('staff: own hours on some days', async () => {
      await page.goto('/_admin/')
      const nav = page.getByRole('navigation', { name: '管理メニュー' })
      await nav.getByRole('link', { name: '予約' }).click()
      await expect(page.getByRole('heading', { name: '予約', level: 1 })).toBeVisible()
      await page.getByRole('link', { name: '担当者', exact: true }).click()
      await expect(page.getByRole('heading', { name: '担当者', level: 1 })).toBeVisible()
      await page.getByRole('link', { name: '担当者を追加' }).click()

      await page.getByLabel('名前').fill(staffName)
      await page.getByLabel('紹介 (任意)').fill('カット担当')
      await page.getByLabel('曜日ごとに決める').check()
      await page.getByLabel('休み', { exact: true }).first().check()
      await page.getByRole('button', { name: '保存', exact: true }).click()
      await expect(page.getByRole('heading', { name: staffName, level: 1 })).toBeVisible()
      await expect(page.getByText('保存しました', { exact: true }).first()).toBeVisible()

      const staff = ((await (await api.get('/api/v1/staff')).json()) as { items: Staff[] }).items
      const saved = staff.find((member) => member.name === staffName)
      expect(saved?.hours).not.toBeNull()
      // Sunday comes first unless the week starts on Monday.
      expect(
        Object.values(saved?.hours ?? {}).some((day) => (day as { closed: boolean }).closed),
      ).toBe(true)
    })

    const slotSlug = `e2e-cut-${suffix}`
    await test.step('a booking form for slots where visitors choose staff', async () => {
      await page.goto('/_admin/forms/new')
      await page.getByRole('radio', { name: /^予約/ }).check()
      await expect(page.getByRole('heading', { name: '予約の設定' })).toBeVisible()
      await page.getByLabel('名前', { exact: true }).first().fill(`E2E カット ${suffix}`)
      await page.getByLabel('スラッグ').fill(slotSlug)
      await page.getByLabel('1 回の長さ (分)').fill('45')
      await page.getByLabel('担当者を選んでもらう').check()
      // Saving without anyone to choose is refused.
      await page.getByLabel('ラベル').first().fill('お名前')
      await page.getByRole('button', { name: '保存', exact: true }).click()
      await expect(page.getByText('担当者を 1 人以上選んでください。')).toBeVisible()

      await page.getByLabel(staffName).check()
      await page.getByRole('button', { name: '保存', exact: true }).click()
      await expect(page).toHaveURL(/\/_admin\/forms\/\d+$/)
      await expect(page.getByText('保存しました', { exact: true }).first()).toBeVisible()

      // What was saved comes back into the editor.
      await page.reload()
      await expect(page.getByLabel('1 回の長さ (分)')).toHaveValue('45')
      await expect(page.getByLabel(staffName)).toBeChecked()
    })

    const eventSlug = `e2e-class-${suffix}`
    await test.step('an event takes bookings through a form for events', async () => {
      const created = await api.post('/api/v1/forms', {
        data: {
          slug: eventSlug,
          name: `E2E 教室 ${suffix}`,
          fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
          kind: 'booking',
          booking: { mode: 'event' },
        },
      })
      expect(created.status(), await created.text()).toBe(201)
      const form = ((await created.json()) as { item: Form }).item

      await page.goto('/_admin/calendar/new')
      await page.getByLabel('タイトル').fill(`E2E 料理教室 ${suffix}`)
      await page.getByLabel('この予定で予約を受け付ける').check()
      await expect(page.getByRole('combobox', { name: '予約フォーム' })).toHaveValue(
        String(form.id),
      )
      await page.getByRole('spinbutton', { name: '定員' }).fill('12')
      await page.getByRole('button', { name: '保存', exact: true }).click()
      await expect(page).toHaveURL(/\/_admin\/calendar(\?|$)/)

      const day = today()
      const entries = (await (
        await api.get('/api/v1/calendar/entries', { params: { from: day, to: day } })
      ).json()) as {
        items: {
          id: number
          title: string
          bookingFormId: number | null
          capacity: number | null
        }[]
      }
      const entry = entries.items.find((item) => item.title === `E2E 料理教室 ${suffix}`)
      expect(entry).toMatchObject({ bookingFormId: form.id, capacity: 12 })
      if (entry) await api.delete(`/api/v1/calendar/entries/${entry.id}`)
    })

    const forms = ((await (await api.get('/api/v1/forms')).json()) as { items: Form[] }).items
    const slot = forms.find((form) => form.slug === slotSlug)
    expect(slot?.kind).toBe('booking')
    await page.goto('/_admin/forms')
    await expect(
      page.getByRole('row', { name: new RegExp(`E2E カット ${suffix}`) }).getByText('予約'),
    ).toBeVisible()
  })
})
