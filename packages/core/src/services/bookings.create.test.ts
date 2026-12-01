import {
  BOOKING_CODE_ALPHABET,
  calendarEntryInputSchema,
  calendarSettingsSchema,
  createFormSchema,
  type ResolvedBooking,
  SETTINGS_KEYS,
  staffInputSchema,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bookings } from '../db/schema/index.ts'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const noTurnstile = { turnstileAvailable: false }
const FIELDS = [{ type: 'text', name: 'name', label: 'お名前', required: true }]
const MON = '2026-12-07'
const TUE = '2026-12-08'
const WED = '2026-12-09'
const answers = {
  values: { name: '山田' },
  meta: { ip: null, userAgent: null, referrer: null, country: null },
}

function slot(values: Partial<ResolvedBooking> = {}): ResolvedBooking {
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

describe('creating and cancelling bookings', () => {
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
      createFormSchema.parse({ slug, name: slug, fields: FIELDS, kind: 'booking', booking }),
      noTurnstile,
    )
  }

  /** Which of `choices`, sent at once, were taken: true for a booking, false for a refusal. */
  async function sendAtOnce(
    form: Awaited<ReturnType<typeof bookingForm>>,
    choices: ResolvedBooking[],
  ) {
    const results = await Promise.allSettled(
      choices.map((choice) => site.kanso.bookings.create(form, choice, answers)),
    )
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'conflict' })
    }
    return results.map((result) => result.status === 'fulfilled')
  }

  it('stores the booking with its answers, and never more than the places left', async () => {
    const form = await bookingForm('consult', { capacity: 2 })
    const taken = await sendAtOnce(form, [slot(), slot(), slot(), slot(), slot()])
    expect(taken.filter(Boolean)).toHaveLength(2)

    const rows = await site.kanso.db.select().from(bookings)
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.status).toBe('confirmed')
      expect(row.code).toMatch(new RegExp(`^[${BOOKING_CODE_ALPHABET}]{8}$`))
      expect(row.submissionId).not.toBeNull()
    }
    const submissions = await site.kanso.forms.submissions.list({ formId: form.id })
    expect(submissions.total).toBe(2)
  })

  it('counts the busiest moment of a slot, not every booking it touches', async () => {
    const form = await bookingForm('consult', { capacity: 2, approval: 'manual' })
    await site.kanso.bookings.create(form, slot(), answers)
    const later = await site.kanso.bookings.create(
      form,
      slot({ startTime: '11:00', endTime: '12:00' }),
      answers,
    )
    expect(later.booking.status).toBe('pending')
    // Overlaps both, but only one at a time.
    const between = slot({ startTime: '10:30', endTime: '11:30' })
    expect(await sendAtOnce(form, [between, between])).toEqual([true, false])
  })

  it('takes one booking per staff member at a time, whichever form', async () => {
    const sato = await site.kanso.staff.create(staffInputSchema.parse({ name: '佐藤' }))
    const suzuki = await site.kanso.staff.create(staffInputSchema.parse({ name: '鈴木' }))
    const settings = { staffMode: 'choose', staffIds: [sato.id, suzuki.id] }
    const cut = await bookingForm('cut', settings)
    const color = await bookingForm('color', settings)
    await site.kanso.bookings.create(cut, slot({ staffId: sato.id }), answers)
    await expect(
      site.kanso.bookings.create(
        color,
        slot({ staffId: sato.id, startTime: '10:30', endTime: '11:30' }),
        answers,
      ),
    ).rejects.toMatchObject({ code: 'conflict' })
    await site.kanso.bookings.create(color, slot({ staffId: suzuki.id }), answers)
    await site.kanso.bookings.create(
      color,
      slot({ staffId: sato.id, startTime: '11:00', endTime: '12:00' }),
      answers,
    )
  })

  it('checks every day of a stay, and the seats of a published event', async () => {
    const rooms = await bookingForm('rooms', { mode: 'day', capacity: 1, maxDays: 3 })
    const stay = (startDate: string, endDate: string): ResolvedBooking =>
      slot({ startDate, endDate, startTime: null, endTime: null })
    await site.kanso.bookings.create(rooms, stay(MON, TUE), answers)
    await expect(site.kanso.bookings.create(rooms, stay(TUE, WED), answers)).rejects.toMatchObject({
      code: 'conflict',
    })
    await site.kanso.bookings.create(rooms, stay(WED, WED), answers)

    const classes = await bookingForm('class', { mode: 'event', maxQuantity: 5 })
    const event = async (published: boolean) =>
      site.kanso.calendar.create(
        calendarEntryInputSchema.parse({
          kind: 'event',
          title: '教室',
          startDate: MON,
          endDate: MON,
          bookingFormId: classes.id,
          capacity: 3,
          published,
        }),
      )
    const open = await event(true)
    const seat = (quantity: number, calendarEntryId = open.id): ResolvedBooking =>
      slot({ startTime: null, endTime: null, calendarEntryId, quantity })
    expect(await sendAtOnce(classes, [seat(2), seat(2), seat(1)])).toEqual([true, false, true])
    const hidden = await event(false)
    await expect(
      site.kanso.bookings.create(classes, seat(1, hidden.id), answers),
    ).rejects.toMatchObject({ code: 'conflict' })
  })

  it('finds a booking by its link and cancels it until the deadline', async () => {
    const form = await bookingForm('consult', { cancelHours: 24 })
    const { booking, token } = await site.kanso.bookings.create(form, slot(), answers)
    const [stored] = await site.kanso.db.select().from(bookings)
    expect(stored?.tokenHash).not.toContain(token)

    const details = await site.kanso.bookings.findByToken(token)
    expect(details).toMatchObject({
      booking: { id: booking.id, code: booking.code, status: 'confirmed' },
      form: { slug: 'consult', name: 'consult' },
      staffName: null,
    })
    expect(await site.kanso.bookings.findByToken('not-a-real-token-at-all')).toBeNull()
    expect(await site.kanso.bookings.findByToken('<script>')).toBeNull()

    // 24 hours before 10:00 on Monday is the last moment.
    await expect(
      site.kanso.bookings.cancelByToken(token, '2026-12-06T10:01'),
    ).rejects.toMatchObject({
      code: 'conflict',
    })
    const cancelled = await site.kanso.bookings.cancelByToken(token, '2026-12-06T10:00')
    expect(cancelled.booking).toMatchObject({ status: 'cancelled' })
    expect(cancelled.booking.cancelledAt).not.toBeNull()
    await expect(
      site.kanso.bookings.cancelByToken(token, '2026-12-01T09:00'),
    ).rejects.toMatchObject({
      code: 'conflict',
    })
    // The place is free again.
    await site.kanso.bookings.create(form, slot(), answers)
  })
})
