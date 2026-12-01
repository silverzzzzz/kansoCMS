import { bookings } from '@kanso/core/schema'
import {
  addDays,
  calendarEntryInputSchema,
  calendarSettingsSchema,
  createFormSchema,
  formsSettingsSchema,
  SETTINGS_KEYS,
  staffInputSchema,
  todayIn,
  WEEKDAYS,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

const context = { allowRawHtml: false }
// The site's time zone is Asia/Tokyo by default; three days ahead is always bookable.
const day = addDays(todayIn('Asia/Tokyo'), 3)
const everyDay = Object.fromEntries(
  WEEKDAYS.map((weekday) => [weekday, { ranges: [{ start: '10:00', end: '12:00' }] }]),
)
const form = 'application/x-www-form-urlencoded'

describe('public booking flow', () => {
  let test: TestApp

  beforeEach(async () => {
    test = createTestApp()
    await test.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: true,
      hours: everyDay,
    })
    await test.kanso.settings.set(SETTINGS_KEYS.forms, formsSettingsSchema, {
      fromEmail: 'noreply@example.com',
      fromName: '',
      notifyTo: 'shop@example.com',
      turnstileSiteKey: '',
    })
  })
  afterEach(() => {
    test.close()
    vi.restoreAllMocks()
  })

  async function bookingPage(slug: string, booking: Record<string, unknown>) {
    const created = await test.kanso.forms.create(
      createFormSchema.parse({
        slug,
        name: '相談の予約',
        successMessage: 'ご来店をお待ちしています。',
        fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
        kind: 'booking',
        booking: { leadHours: 0, ...booking },
      }),
      { turnstileAvailable: false },
    )
    await test.kanso.pages.create(
      {
        slug: 'reserve',
        title: '予約',
        status: 'published',
        bodyJson: { type: 'doc', content: [{ type: 'form', attrs: { slug } }] },
      },
      context,
    )
    return created
  }

  const get = (path: string) => test.request(path)
  const post = async (body: Record<string, string>) => {
    const response = await test.request('/reserve', {
      method: 'POST',
      body: new URLSearchParams(body).toString(),
      headers: { 'content-type': form },
    })
    await test.flush()
    return response
  }

  it('walks from a date to a booking without JavaScript', async () => {
    await bookingPage('consult', {
      durationMinutes: 60,
      intervalMinutes: 60,
      capacity: 2,
      maxQuantity: 2,
    })

    const dates = await get('/reserve')
    expect(dates.headers.get('cache-control')).toBe('no-store')
    const datesHtml = await dates.text()
    expect(datesHtml).toContain('日付を選んでください')
    expect(datesHtml).toContain(`?booking=consult&amp;date=${day}#kanso-booking-consult`)

    const times = await (await get(`/reserve?booking=consult&date=${day}`)).text()
    expect(times).toContain('時間を選んでください')
    expect(times).toContain(`date=${day}&amp;time=10%3A00`)

    const details = await (await get(`/reserve?booking=consult&date=${day}&time=10:00`)).text()
    expect(details).toContain('お客さまの情報')
    expect(details).toContain(`name="_date" value="${day}"`)
    expect(details).toContain('name="_time" value="10:00"')
    expect(details).toContain('<label for="kanso-booking-consult-quantity">人数</label>')

    const choice = { _form: 'consult', _date: day, _time: '10:00', _quantity: '2', name: '山田' }
    const confirm = await post({ ...choice, _step: 'confirm' })
    expect(confirm.status).toBe(200)
    const confirmHtml = await confirm.text()
    expect(confirmHtml).toContain('予約内容の確認')
    expect(confirmHtml).toContain('<dt>人数</dt><dd>2</dd>')
    expect(confirmHtml).toContain('<input type="hidden" name="name" value="山田"/>')

    const booked = await post({ ...choice, _step: 'book' })
    expect(booked.status).toBe(303)
    const location = booked.headers.get('location') ?? ''
    expect(location).toMatch(/^\/_booking\/[A-Za-z0-9_-]{43}\?done$/)
    const send = test.env.EMAIL.send as unknown as ReturnType<typeof vi.fn>
    expect(send).toHaveBeenCalledOnce()

    const [row] = await test.kanso.db.select().from(bookings)
    expect(row).toMatchObject({ startDate: day, startTime: '10:00', quantity: 2 })
    // The shop's mail says what was booked and links to the booking in the admin.
    const mail = send.mock.calls[0]?.[0] as { to: string; subject: string; text: string }
    expect(mail.to).toBe('shop@example.com')
    expect(mail.subject).toMatch(/^\[.+\] 予約: 相談の予約 \d+月\d+日\(.\) 10:00–11:00$/)
    expect(mail.text).toContain(`予約番号: ${row?.code}`)
    expect(mail.text).toContain('数: 2\n\nお名前: 山田')
    expect(mail.text).toContain(`/_admin/bookings/${row?.id}`)
    const page = await get(location)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(page.headers.get('x-robots-tag')).toBe('noindex')
    const pageHtml = await page.text()
    expect(pageHtml).toContain('予約が確定しました')
    expect(pageHtml).toContain('ご来店をお待ちしています。')
    expect(pageHtml).toContain(row?.code ?? 'missing code')
    expect(pageHtml).toContain('予約を取り消す')

    // The slot is gone; booking it again is refused and sends the visitor back to the times.
    const after = await (await get(`/reserve?booking=consult&date=${day}`)).text()
    expect(after).toMatch(/is-full">\s*<span class="kanso-booking__when">10:00 – 11:00/)
    const again = await post({ ...choice, _step: 'book' })
    expect(again.status).toBe(409)
    const againHtml = await again.text()
    expect(againHtml).toContain('選んだ枠はちょうど埋まりました')
    expect(againHtml).toContain('時間を選んでください')
  })

  it('keeps the answers when a field is wrong, and drops a bot quietly', async () => {
    await bookingPage('consult', {})
    const choice = { _form: 'consult', _date: day, _time: '10:00' }
    const wrong = await post({ ...choice, _step: 'confirm', name: '' })
    expect(wrong.status).toBe(422)
    const wrongHtml = await wrong.text()
    expect(wrongHtml).toContain('必須項目です')
    expect(wrongHtml).toContain('お客さまの情報')

    const bot = await post({ ...choice, _step: 'confirm', name: 'bot', _hp: 'x' })
    expect(bot.status).toBe(200)
    expect(await bot.text()).toContain('ご来店をお待ちしています。')
    expect(await test.kanso.db.select().from(bookings)).toHaveLength(0)
  })

  it('lets the visitor choose staff or no preference', async () => {
    const sato = await test.kanso.staff.create(
      staffInputSchema.parse({ name: '佐藤', sortOrder: 1 }),
    )
    const suzuki = await test.kanso.staff.create(
      staffInputSchema.parse({ name: '鈴木', description: 'カラーが得意です' }),
    )
    await bookingPage('cut', {
      staffMode: 'choose',
      staffIds: [sato.id, suzuki.id],
      durationMinutes: 60,
      intervalMinutes: 60,
    })
    const staffStep = await (await get(`/reserve?booking=cut&date=${day}&time=10:00`)).text()
    expect(staffStep).toContain('担当者を選んでください')
    expect(staffStep).toContain('指名なし')
    expect(staffStep.indexOf('鈴木')).toBeLessThan(staffStep.indexOf('佐藤'))
    expect(staffStep).toContain('カラーが得意です')

    const choice = { _form: 'cut', _date: day, _time: '10:00', _staff: 'any', name: '山田' }
    const confirm = await (await post({ ...choice, _step: 'confirm' })).text()
    expect(confirm).toContain('<dt>担当者</dt><dd>指名なし</dd>')
    expect((await post({ ...choice, _step: 'book' })).status).toBe(303)
    expect((await post({ ...choice, _step: 'book' })).status).toBe(303)
    expect((await post({ ...choice, _step: 'book' })).status).toBe(409)
    const rows = await test.kanso.db.select().from(bookings)
    // No preference goes to whoever is first in display order and free.
    expect(rows.map((row) => row.staffId)).toEqual([suzuki.id, sato.id])
  })

  it('books seats of an event', async () => {
    const classes = await bookingPage('class', { mode: 'event', maxQuantity: 5 })
    const event = await test.kanso.calendar.create(
      calendarEntryInputSchema.parse({
        kind: 'event',
        title: '夜の教室',
        startDate: day,
        endDate: day,
        allDay: false,
        startTime: '18:00',
        bookingFormId: classes.id,
        capacity: 3,
      }),
    )
    const list = await (await get(`/reserve?booking=class&month=${day.slice(0, 7)}`)).text()
    expect(list).toContain('予定を選んでください')
    expect(list).toContain('夜の教室')
    expect(list).toContain('残り 3')

    const choice = { _form: 'class', _date: day, _event: String(event.id), name: '山田' }
    expect((await post({ ...choice, _quantity: '2', _step: 'book' })).status).toBe(303)
    const full = await post({ ...choice, _quantity: '2', _step: 'book' })
    expect(full.status).toBe(409)
    expect(await full.text()).toContain('残り 1')
  })

  it('cancels from the booking page until the deadline', async () => {
    const consult = await bookingPage('consult', { cancelHours: 0 })
    const { token } = await test.kanso.bookings.create(
      consult,
      {
        startDate: day,
        endDate: day,
        startTime: '10:00',
        endTime: '11:00',
        staffId: null,
        calendarEntryId: null,
        quantity: 1,
      },
      {
        values: { name: '山田' },
        meta: { ip: null, userAgent: null, referrer: null, country: null },
      },
    )
    const cancel = () =>
      test.request(`/_booking/${token}`, {
        method: 'POST',
        body: '',
        headers: { 'content-type': form },
      })
    const cancelled = await cancel()
    expect(cancelled.status).toBe(303)
    expect(cancelled.headers.get('location')).toBe(`/_booking/${token}?cancelled`)
    await test.flush()
    const send = test.env.EMAIL.send as unknown as ReturnType<typeof vi.fn>
    expect(send).toHaveBeenCalledOnce()
    const mail = send.mock.calls[0]?.[0] as { subject: string; text: string }
    expect(mail.subject).toContain('予約の取り消し: 相談の予約')
    expect(mail.text).toContain('お客さんが予約を取り消しました。')
    const page = await (await get(`/_booking/${token}?cancelled`)).text()
    expect(page).toContain('予約を取り消しました。')
    expect(page).toContain('取り消し済み')
    expect(page).not.toContain('予約を取り消す</button>')

    const twice = await cancel()
    expect(twice.status).toBe(409)
    const missing = await get('/_booking/no-such-booking-token-here')
    expect(missing.status).toBe(404)
    expect(await missing.text()).toContain('予約が見つかりません')
  })

  it('passes the booking step through Turnstile and the rate limit', async () => {
    await bookingPage('consult', { capacity: 50 })
    const consult = await test.kanso.forms.findBySlug('consult')
    await test.kanso.forms.update(
      consult?.id ?? 0,
      { turnstile: true },
      { turnstileAvailable: true },
    )
    const choice = { _form: 'consult', _date: day, _time: '10:00', name: '山田' }
    // No keys are set up, so Turnstile cannot pass: the confirmation is shown again.
    const blocked = await post({ ...choice, _step: 'book' })
    expect(blocked.status).toBe(422)
    const blockedHtml = await blocked.text()
    expect(blockedHtml).toContain('Turnstile が設定されていません。')
    expect(blockedHtml).toContain('予約内容の確認')
    expect(await test.kanso.db.select().from(bookings)).toHaveLength(0)

    await test.kanso.forms.update(
      consult?.id ?? 0,
      { turnstile: false },
      { turnstileAvailable: true },
    )
    const from = (ip: string) =>
      test.request('/reserve', {
        method: 'POST',
        body: new URLSearchParams({ ...choice, _step: 'book' }).toString(),
        headers: { 'content-type': form, 'cf-connecting-ip': ip },
      })
    const statuses: number[] = []
    for (let attempt = 0; attempt < 11; attempt++) statuses.push((await from('203.0.113.7')).status)
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(303))
    expect(statuses[10]).toBe(429)
    expect((await from('203.0.113.8')).status).toBe(303)
  })

  it('marks a calendar block with the places of a booking form', async () => {
    const consult = await bookingPage('consult', { durationMinutes: 60, intervalMinutes: 60 })
    for (const startTime of ['10:00', '11:00']) {
      await test.kanso.bookings.create(
        consult,
        {
          startDate: day,
          endDate: day,
          startTime,
          endTime: startTime === '10:00' ? '11:00' : '12:00',
          staffId: null,
          calendarEntryId: null,
          quantity: 1,
        },
        {
          values: { name: '山田' },
          meta: { ip: null, userAgent: null, referrer: null, country: null },
        },
      )
    }
    const calendar = (booking: string) => ({ type: 'calendar', attrs: { view: 'month', booking } })
    const page = (slug: string, content: unknown[]) =>
      test.kanso.pages.create(
        { slug, title: slug, status: 'published', bodyJson: { type: 'doc', content } as never },
        context,
      )
    await page('hours', [calendar('consult'), calendar('no-such-form')])
    await page('reserve-here', [calendar('consult'), { type: 'form', attrs: { slug: 'consult' } }])
    const month = `?calendar=${day.slice(0, 7)}`

    const hours = await get(`/hours${month}`)
    expect(hours.headers.get('cache-control')).toBe('no-store')
    const hoursHtml = await hours.text()
    // The booked-out day, once: the other table names no booking form and shows no marks.
    expect(hoursHtml.match(/kanso-calendar__availability is-full/g)).toHaveLength(1)
    expect(hoursHtml).toContain('<span class="visually-hidden">満席</span>')
    expect(hoursHtml).toContain('class="kanso-calendar__legend"')
    // The booking form is elsewhere, so the days are not links.
    expect(hoursHtml).not.toContain('?booking=consult')

    const here = await (await get(`/reserve-here${month}`)).text()
    // A free day of the same month links to the form's time step; the full day does not.
    const free = addDays(day, 1).startsWith(day.slice(0, 7)) ? addDays(day, 1) : addDays(day, -1)
    expect(here).toContain(
      `href="/reserve-here?booking=consult&amp;date=${free}#kanso-booking-consult"`,
    )
    expect(here).not.toContain(`date=${day}#kanso-booking-consult`)
  })

  it('takes nothing while the calendar is off, and not through the JSON API', async () => {
    await bookingPage('consult', {})
    const json = await test.request('/api/v1/public/forms/consult/submissions', {
      method: 'POST',
      json: { name: '山田' },
    })
    expect(json.status).toBe(400)

    await test.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: false,
      hours: everyDay,
    })
    expect(await (await get('/reserve')).text()).toContain('現在、予約は受け付けていません。')
    const refused = await post({
      _form: 'consult',
      _date: day,
      _time: '10:00',
      name: '山田',
      _step: 'book',
    })
    expect(refused.status).toBe(422)
    expect(await test.kanso.db.select().from(bookings)).toHaveLength(0)
  })
})
