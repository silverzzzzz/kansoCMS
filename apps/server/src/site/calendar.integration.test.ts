import {
  addMonths,
  type CalendarEntryInput,
  calendarEntryInputSchema,
  calendarSettingsSchema,
  todayIn,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'
import { MONTHS_AHEAD, requestedMonth } from './calendar.tsx'

const context = { allowRawHtml: false }

function calendarDoc(view: 'month' | 'list') {
  return {
    type: 'doc' as const,
    content: [
      { type: 'paragraph' as const, content: [{ type: 'text' as const, text: '営業日のご案内' }] },
      { type: 'calendar' as const, attrs: { view, booking: null } },
    ],
  }
}

describe('public calendar', () => {
  let test: TestApp
  // The site's time zone is Asia/Tokyo by default.
  const today = todayIn('Asia/Tokyo')
  const month = today.slice(0, 7)

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  async function enable(hours: Record<string, unknown> = {}) {
    await test.kanso.settings.set('calendar', calendarSettingsSchema, {
      enabled: true,
      weekStartsOn: 'sun',
      hours,
    })
  }

  async function entry(values: CalendarEntryInput) {
    return test.kanso.calendar.create(calendarEntryInputSchema.parse(values))
  }

  async function page(view: 'month' | 'list') {
    await test.kanso.pages.create(
      { slug: 'hours', title: '営業日', status: 'published', bodyJson: calendarDoc(view) },
      context,
    )
  }

  it('shows nothing while the calendar is switched off', async () => {
    await page('month')
    await entry({ kind: 'event', title: '見えない予定', startDate: today, endDate: today })

    const html = await (await test.request('/hours')).text()

    expect(html).toContain('営業日のご案内')
    expect(html).not.toContain('kanso-calendar')
    expect(html).not.toContain('見えない予定')
  })

  it('draws the month with today, closed days, hours and published events', async () => {
    await enable({ wed: { closed: true }, thu: { ranges: [{ start: '10:00', end: '19:00' }] } })
    await page('month')
    await entry({
      kind: 'event',
      title: '<b>教室</b>',
      startDate: today,
      endDate: today,
      allDay: false,
      startTime: '18:00',
      endTime: '20:00',
      url: '/events/class',
      description: '持ち物は不要です。',
    })
    await entry({
      kind: 'event',
      title: '下書きの予定',
      startDate: today,
      endDate: today,
      published: false,
    })
    await entry({
      kind: 'closed',
      title: '棚卸し',
      startDate: `${month}-15`,
      endDate: `${month}-15`,
    })

    test.resetQueries()
    const response = await test.request('/hours')
    const html = await response.text()

    expect(response.status).toBe(200)
    expect(html).toContain(`id="kanso-calendar-1"`)
    expect(html).toContain(`${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月`)
    expect(html).toContain('aria-current="date"')
    expect(html).toContain('休み (棚卸し)')
    expect(html).toContain('10:00–19:00')
    // Titles are text, never markup.
    expect(html).toContain('&lt;b&gt;教室&lt;/b&gt;')
    expect(html).not.toContain('<b>教室</b>')
    expect(html).toContain('href="/events/class"')
    expect(html).toContain('18:00–20:00')
    expect(html).toContain('持ち物は不要です。')
    expect(html).not.toContain('下書きの予定')
    // Previous and next month, kept out of search engines' crawl.
    expect(html).toContain(`href="/hours?calendar=${addMonths(month, -1)}#kanso-calendar-1"`)
    expect(html).toContain(`href="/hours?calendar=${addMonths(month, 1)}#kanso-calendar-1"`)
    expect(html).toContain('rel="nofollow"')
    // The calendar adds the settings read and one range query to the page.
    expect(test.queries()).toBeLessThanOrEqual(20)
  })

  it('moves to another month with ?calendar=, within the allowed window', async () => {
    await enable()
    await page('month')
    const next = addMonths(month, 1)
    await entry({
      kind: 'event',
      title: '来月の催し',
      startDate: `${next}-10`,
      endDate: `${next}-10`,
    })

    const nextHtml = await (await test.request(`/hours?calendar=${next}`)).text()
    expect(nextHtml).toContain('来月の催し')
    expect(nextHtml).not.toContain('aria-current="date"')
    // Going back to this month drops the parameter.
    expect(nextHtml).toContain(`href="/hours#kanso-calendar-1"`)

    const thisHtml = await (await test.request('/hours')).text()
    expect(thisHtml).not.toContain('来月の催し')

    expect(requestedMonth('2026-13', today)).toBe(month)
    expect(requestedMonth('nonsense', today)).toBe(month)
    expect(requestedMonth(addMonths(month, MONTHS_AHEAD + 1), today)).toBe(month)
    expect(requestedMonth(addMonths(month, MONTHS_AHEAD), today)).toBe(
      addMonths(month, MONTHS_AHEAD),
    )
    const last = await (
      await test.request(`/hours?calendar=${addMonths(month, MONTHS_AHEAD)}`)
    ).text()
    expect(last).not.toContain(`?calendar=${addMonths(month, MONTHS_AHEAD + 1)}`)
  })

  it('lists what is coming in the list view', async () => {
    await enable()
    await page('list')
    await entry({
      kind: 'event',
      title: '過去の催し',
      startDate: '2020-01-01',
      endDate: '2020-01-01',
    })
    await entry({ kind: 'event', title: '今日の催し', startDate: today, endDate: today })
    await entry({ kind: 'closed', title: '臨時休業', startDate: today, endDate: today })

    const html = await (await test.request('/hours')).text()

    expect(html).toContain('これからの予定')
    expect(html).toContain('今日の催し')
    expect(html).toContain('臨時休業')
    expect(html).not.toContain('過去の催し')
    expect(html).not.toContain('<table')
  })

  it('says so when nothing is scheduled', async () => {
    await enable()
    await page('list')
    const html = await (await test.request('/hours')).text()
    expect(html).toContain('予定はありません。')
  })
})
