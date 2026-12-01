import {
  addDays,
  type CalendarEntry,
  calendarFeedSettingsSchema,
  calendarSettingsSchema,
  createFormSchema,
  SETTINGS_KEYS,
  todayIn,
  WEEKDAYS,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FEED_MAX_BYTES } from './calendar-feed.ts'
import { runCalendarFeed } from './scheduled.ts'
import { createTestApp, type TestApp } from './testing.ts'

const today = todayIn('Asia/Tokyo')
const closedDay = addDays(today, 3)
const eventDay = addDays(today, 4)
const compact = (date: string) => date.replaceAll('-', '')

const CALENDAR = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  `DTSTART;VALUE=DATE:${compact(closedDay)}`,
  `DTEND;VALUE=DATE:${compact(addDays(closedDay, 1))}`,
  'UID:closed@example.com',
  'SUMMARY:臨時休業',
  'END:VEVENT',
  'BEGIN:VEVENT',
  `DTSTART;TZID=Asia/Tokyo:${compact(eventDay)}T140000`,
  `DTEND;TZID=Asia/Tokyo:${compact(eventDay)}T150000`,
  'UID:event@example.com',
  'SUMMARY:説明会',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

type View = {
  settings: { url: string | null }
  status: {
    count: number
    checkedAt: string | null
    importedAt: string | null
    error: { code: string; status?: number } | null
  }
}

describe('external calendar import', () => {
  let test: TestApp
  let fetcher: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    test = createTestApp()
    fetcher = vi.fn(
      async () => new Response(CALENDAR, { headers: { 'content-type': 'text/calendar' } }),
    )
    vi.stubGlobal('fetch', fetcher)
    const open = { ranges: [{ start: '10:00', end: '12:00' }] }
    await test.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: true,
      hours: Object.fromEntries(WEEKDAYS.map((day) => [day, open])),
    })
  })
  afterEach(() => {
    test.close()
    vi.unstubAllGlobals()
  })

  const save = (json: Record<string, unknown>) =>
    test.request('/api/v1/settings/calendar-feed', { method: 'PUT', json })
  const refresh = async () =>
    (await (
      await test.request('/api/v1/settings/calendar-feed/refresh', { method: 'POST' })
    ).json()) as View

  it('imports the calendar into the public calendar, availability and the admin', async () => {
    await test.signIn()
    const saved = await save({ url: 'webcal://calendar.example/basic.ics' })
    expect(saved.status).toBe(200)
    const view = (await saved.json()) as View
    expect(view.settings.url).toBe('https://calendar.example/basic.ics')
    expect(view.status).toMatchObject({ count: 2, error: null })
    expect(fetcher).toHaveBeenCalledWith('https://calendar.example/basic.ics', expect.anything())

    await test.kanso.pages.create(
      {
        slug: 'hours',
        title: '営業日',
        status: 'published',
        bodyJson: {
          type: 'doc',
          content: [{ type: 'calendar', attrs: { view: 'list', booking: null } }],
        },
      },
      { allowRawHtml: false },
    )
    const html = await (await test.request('/hours')).text()
    expect(html).toContain('臨時休業')
    expect(html).toContain('説明会')

    const form = await test.kanso.forms.create(
      createFormSchema.parse({
        slug: 'consult',
        name: '相談',
        fields: [{ type: 'text', name: 'name', label: 'お名前' }],
        kind: 'booking',
        booking: { leadHours: 0 },
      }),
      { turnstileAvailable: false },
    )
    const { days } = await test.kanso.bookings.availability(
      form,
      { from: closedDay, to: eventDay },
      { timeZone: 'Asia/Tokyo' },
    )
    expect(days.map((day) => day.unavailable)).toEqual(['closed', null])

    const listed = (await (
      await test.request(`/api/v1/calendar/entries?from=${closedDay}&to=${eventDay}`)
    ).json()) as { items: CalendarEntry[] }
    expect(listed.items.map((item) => [item.title, item.imported, item.id < 0])).toEqual([
      ['臨時休業', true, true],
      ['説明会', true, true],
    ])

    // Imported entries and the address stay out of exports and backups.
    const exported = await test.kanso.transfer.export({ settings: true })
    expect(exported.calendar).toEqual([])
    expect(Object.keys(exported.settings ?? {})).not.toContain(SETTINGS_KEYS.calendarFeed)
  })

  it('keeps the last entries when a read fails, and drops them when switched off', async () => {
    await test.signIn()
    await save({ url: 'https://calendar.example/basic.ics' })

    fetcher.mockResolvedValueOnce(new Response('gone', { status: 404 }))
    expect((await refresh()).status).toMatchObject({
      count: 2,
      error: { code: 'http', status: 404 },
    })
    fetcher.mockRejectedValueOnce(new TypeError('fetch failed'))
    expect((await refresh()).status).toMatchObject({ count: 2, error: { code: 'network' } })
    fetcher.mockResolvedValueOnce(new Response('<html>sign in</html>'))
    expect((await refresh()).status).toMatchObject({ count: 2, error: { code: 'not_ical' } })
    fetcher.mockResolvedValueOnce(
      new Response('x', { headers: { 'content-length': String(FEED_MAX_BYTES + 1) } }),
    )
    expect((await refresh()).status).toMatchObject({ count: 2, error: { code: 'too_large' } })
    expect((await refresh()).status).toMatchObject({ count: 2, error: null })

    const off = (await (await save({ url: null })).json()) as View
    expect(off.status).toMatchObject({ count: 0, checkedAt: null, importedAt: null })
    expect(await test.kanso.calendar.list({ from: closedDay, to: eventDay })).toEqual([])
  })

  it('reads again every day and renews the page cache only when something changed', async () => {
    await test.kanso.settings.set(SETTINGS_KEYS.calendarFeed, calendarFeedSettingsSchema, {
      url: 'https://calendar.example/basic.ics',
    })
    const first = await test.kanso.cacheVersion.get()
    await runCalendarFeed(test.env)
    const second = await test.kanso.cacheVersion.get()
    expect(second).not.toBe(first)
    await runCalendarFeed(test.env)
    expect(await test.kanso.cacheVersion.get()).toBe(second)
  })

  it('is for administrators only', async () => {
    await test.signIn({ role: 'editor', email: 'editor@example.com' })
    expect((await test.request('/api/v1/settings/calendar-feed')).status).toBe(403)
    expect((await save({ url: 'https://calendar.example/basic.ics' })).status).toBe(403)
  })
})
