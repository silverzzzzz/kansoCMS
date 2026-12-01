import {
  calendarEntryInputSchema,
  calendarSettingsSchema,
  createFormSchema,
  SETTINGS_KEYS,
  staffInputSchema,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bookings } from '../db/schema/index.ts'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const noTurnstile = { turnstileAvailable: false }
const FIELDS = [{ type: 'text', name: 'name', label: 'お名前', required: true }]
// 2026-12-07 is a Monday; "now" is 09:00 on 2026-12-01 in Tokyo.
const MON = '2026-12-07'
const tokyo = { timeZone: 'Asia/Tokyo', now: new Date('2026-12-01T00:00:00Z') }
const monday = { from: MON, to: MON }

describe('booking availability', () => {
  let site: TestKanso
  let serial = 0

  beforeEach(async () => {
    site = createTestKanso()
    await site.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: true,
      hours: { mon: { ranges: [{ start: '10:00', end: '12:00' }] } },
    })
  })
  afterEach(() => site.close())

  function bookingForm(slug: string, booking: Record<string, unknown>) {
    return site.kanso.forms.create(
      createFormSchema.parse({ slug, name: slug, fields: FIELDS, kind: 'booking', booking }),
      noTurnstile,
    )
  }

  async function book(values: Partial<typeof bookings.$inferInsert> & { formId: number }) {
    serial += 1
    await site.kanso.db.insert(bookings).values({
      code: `CODE${serial}`,
      tokenHash: `hash${serial}`,
      startDate: MON,
      endDate: MON,
      ...values,
    })
  }

  it('counts the bookings that are not cancelled, in four queries', async () => {
    const form = await bookingForm('consult', { durationMinutes: 60, intervalMinutes: 60 })
    await book({ formId: form.id, startTime: '10:00', endTime: '11:00', status: 'pending' })
    await book({ formId: form.id, startTime: '11:00', endTime: '12:00', status: 'cancelled' })

    site.resetQueries()
    const result = await site.kanso.bookings.availability(form, monday, tokyo)
    expect(site.queries()).toBeLessThanOrEqual(4)
    expect(result.calendarEnabled).toBe(true)
    expect(result.days[0]?.slots.map((slot) => [slot.start, slot.remaining])).toEqual([
      ['10:00', 0],
      ['11:00', 1],
    ])
  })

  it('keeps staff busy across forms and leaves out unpublished entries', async () => {
    const sato = await site.kanso.staff.create(
      staffInputSchema.parse({ name: '佐藤', sortOrder: 1 }),
    )
    const suzuki = await site.kanso.staff.create(staffInputSchema.parse({ name: '鈴木' }))
    const tanaka = await site.kanso.staff.create(
      staffInputSchema.parse({ name: '田中', active: false }),
    )
    const cut = await bookingForm('cut', {
      staffMode: 'choose',
      staffIds: [sato.id, suzuki.id, tanaka.id],
      durationMinutes: 60,
      intervalMinutes: 60,
    })
    const color = await bookingForm('color', {
      staffMode: 'choose',
      staffIds: [suzuki.id],
      durationMinutes: 60,
    })
    await book({ formId: color.id, staffId: suzuki.id, startTime: '10:00', endTime: '11:00' })
    await site.kanso.calendar.create(
      calendarEntryInputSchema.parse({
        kind: 'closed',
        startDate: MON,
        endDate: MON,
        published: false,
      }),
    )

    const result = await site.kanso.bookings.availability(cut, monday, tokyo)
    expect(result.staff.map((member) => member.name)).toEqual(['鈴木', '佐藤'])
    expect(result.days[0]?.slots.map((slot) => [slot.start, slot.staffIds])).toEqual([
      ['10:00', [sato.id]],
      ['11:00', [suzuki.id, sato.id]],
    ])
  })

  it('counts the seats of the form’s events, and refuses other forms and long ranges', async () => {
    const classes = await bookingForm('class', { mode: 'event', leadHours: 0 })
    const event = await site.kanso.calendar.create(
      calendarEntryInputSchema.parse({
        kind: 'event',
        title: '教室',
        startDate: MON,
        endDate: MON,
        allDay: false,
        startTime: '18:00',
        bookingFormId: classes.id,
        capacity: 5,
      }),
    )
    await book({ formId: classes.id, calendarEntryId: event.id, quantity: 2 })
    await book({ formId: classes.id, calendarEntryId: event.id, status: 'cancelled' })

    const result = await site.kanso.bookings.availability(classes, monday, tokyo)
    expect(result.days[0]?.events).toEqual([
      {
        entryId: event.id,
        title: '教室',
        startTime: '18:00',
        endTime: null,
        endDate: MON,
        total: 5,
        remaining: 3,
      },
    ])

    const contact = await site.kanso.forms.create(
      createFormSchema.parse({ slug: 'contact', name: 'contact', fields: FIELDS }),
      noTurnstile,
    )
    await expect(site.kanso.bookings.availability(contact, monday, tokyo)).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(
      site.kanso.bookings.availability(classes, { from: MON, to: '2027-02-07' }, tokyo),
    ).rejects.toMatchObject({ code: 'validation' })
  })
})
