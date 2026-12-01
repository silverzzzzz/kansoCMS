import {
  BOOKING_LIST_MAX,
  calendarSettingsSchema,
  createFormSchema,
  type ResolvedBooking,
  SETTINGS_KEYS,
  staffInputSchema,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bookings } from '../db/schema/index.ts'
import { buildBookingsCsv } from '../forms/csv.ts'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const noTurnstile = { turnstileAvailable: false }
const FIELDS = [
  { type: 'textarea', name: 'note', label: 'ご要望' },
  { type: 'text', name: 'name', label: 'お名前', required: true },
  { type: 'email', name: 'email', label: 'メール' },
]
const MON = '2026-12-07'
const TUE = '2026-12-08'
const meta = { ip: null, userAgent: null, referrer: null, country: null }

function at(values: Partial<ResolvedBooking>): ResolvedBooking {
  return {
    startDate: MON,
    endDate: MON,
    startTime: '10:00',
    endTime: '11:00',
    staffId: null,
    calendarEntryId: null,
    quantity: 1,
    ...values,
  }
}

describe('bookings in the admin', () => {
  let site: TestKanso

  beforeEach(async () => {
    site = createTestKanso()
    await site.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: true,
    })
  })
  afterEach(() => site.close())

  function bookingForm(slug: string, booking: Record<string, unknown>) {
    return site.kanso.forms.create(
      createFormSchema.parse({
        slug,
        name: `${slug} の予約`,
        fields: FIELDS,
        kind: 'booking',
        booking,
      }),
      noTurnstile,
    )
  }

  async function setUp() {
    const sato = await site.kanso.staff.create(staffInputSchema.parse({ name: '佐藤' }))
    const cut = await bookingForm('cut', {
      staffMode: 'choose',
      staffIds: [sato.id],
      approval: 'manual',
    })
    const rooms = await bookingForm('rooms', { mode: 'day', capacity: 3 })
    const book = (form: typeof cut, booking: ResolvedBooking, name: string, note = '') =>
      site.kanso.bookings.create(form, booking, {
        values: { note, name, email: `${name}@example.com` },
        meta,
      })
    const late = await book(
      cut,
      at({ startTime: '11:00', endTime: '12:00', staffId: sato.id }),
      '鈴木',
    )
    const early = await book(cut, at({ staffId: sato.id }), '山田', '短めに')
    const stay = await book(
      rooms,
      at({ endDate: TUE, startTime: null, endTime: null, quantity: 2 }),
      '田中',
    )
    const next = await book(
      rooms,
      at({ startDate: TUE, endDate: TUE, startTime: null, endTime: null }),
      '高橋',
    )
    return { cut, rooms, late, early, stay, next }
  }

  it('lists the bookings of some days in time order, with who booked', async () => {
    const { cut, rooms, late, early, stay } = await setUp()

    site.resetQueries()
    const monday = await site.kanso.bookings.list({ from: MON, to: MON })
    expect(site.queries()).toBe(1)
    expect(monday.truncated).toBe(false)
    // The stay that starts on Monday comes before the timed bookings of that day.
    expect(monday.items.map((item) => item.code)).toEqual([
      stay.booking.code,
      early.booking.code,
      late.booking.code,
    ])
    expect(monday.items[1]).toMatchObject({
      formName: 'cut の予約',
      formSlug: 'cut',
      staffName: '佐藤',
      eventTitle: null,
      // The first answered text, email or phone field: the textarea is skipped.
      customer: '山田',
      status: 'pending',
    })
    expect(monday.items[1]).not.toHaveProperty('answers')

    const tuesdayRooms = await site.kanso.bookings.list({ from: TUE, to: TUE, formId: rooms.id })
    expect(tuesdayRooms.items.map((item) => item.customer)).toEqual(['田中', '高橋'])
    const pending = await site.kanso.bookings.list({
      from: MON,
      to: TUE,
      formId: cut.id,
      status: 'pending',
    })
    expect(pending.items).toHaveLength(2)
  })

  it('confirms and cancels, but never brings a cancelled booking back', async () => {
    const { early, stay } = await setUp()
    const detail = await site.kanso.bookings.get(early.booking.id)
    expect(detail.answers).toEqual({ note: '短めに', name: '山田', email: '山田@example.com' })
    expect(detail.fields.map((field) => field.name)).toEqual(['note', 'name', 'email'])

    const confirmed = await site.kanso.bookings.setStatus(early.booking.id, 'confirmed')
    expect(confirmed.status).toBe('confirmed')
    expect((await site.kanso.bookings.setStatus(early.booking.id, 'confirmed')).status).toBe(
      'confirmed',
    )
    const cancelled = await site.kanso.bookings.setStatus(stay.booking.id, 'cancelled')
    expect(cancelled).toMatchObject({ status: 'cancelled' })
    expect(cancelled.cancelledAt).not.toBeNull()
    await expect(site.kanso.bookings.setStatus(stay.booking.id, 'confirmed')).rejects.toMatchObject(
      { code: 'conflict' },
    )
    await expect(site.kanso.bookings.get(99_999)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('writes a CSV with a column per field for one form, or one for all answers', async () => {
    const { cut } = await setUp()
    const rows = await site.kanso.bookings.listForExport({ from: MON, to: TUE })
    const all = buildBookingsCsv(rows, null).split('\r\n')
    expect(all[0]).toBe(
      '﻿code,status,form,startDate,endDate,startTime,endTime,staff,event,quantity,createdAt,cancelledAt,answers',
    )
    expect(all[2]).toContain(',pending,cut の予約,2026-12-07,2026-12-07,10:00,11:00,佐藤,,1,')
    expect(all[2]).toContain('ご要望: 短めに / お名前: 山田 / メール: 山田@example.com')

    const one = buildBookingsCsv(
      await site.kanso.bookings.listForExport({ from: MON, to: TUE, formId: cut.id }),
      cut.fieldsJson,
    ).split('\r\n')
    expect(one[0]).toMatch(/,cancelledAt,ご要望,お名前,メール$/)
    expect(one[1]).toMatch(/,短めに,山田,山田@example\.com$/)
  })

  it('cuts a long list off and says so', async () => {
    const { rooms } = await setUp()
    // Already 4 bookings; these make one more than a list shows.
    site.exec(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${BOOKING_LIST_MAX - 3})
       insert into bookings (form_id, start_date, end_date, code, token_hash)
       select ${rooms.id}, '${TUE}', '${TUE}', 'BULK' || i, 'bulk-' || i from n`,
    )
    expect(await site.kanso.db.select().from(bookings)).toHaveLength(BOOKING_LIST_MAX + 1)
    const list = await site.kanso.bookings.list({ from: MON, to: TUE })
    expect(list.items).toHaveLength(BOOKING_LIST_MAX)
    expect(list.truncated).toBe(true)
  })
})
