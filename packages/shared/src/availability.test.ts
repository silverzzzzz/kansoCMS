import { describe, expect, it } from 'vitest'
import {
  type AvailabilityInput,
  type AvailabilityStaff,
  type BookedTime,
  bookingAvailability,
  choiceRange,
  resolveChoice,
} from './availability.ts'
import { bookingChoiceSchema, bookingSettingsSchema } from './booking.ts'
import {
  addMinutes,
  type CalendarEntry,
  calendarEntryInputSchema,
  calendarSettingsSchema,
  nowIn,
} from './calendar.ts'

// 2026-12-07 is a Monday.
const MON = '2026-12-07'
const TUE = '2026-12-08'
const WED = '2026-12-09'
const THU = '2026-12-10'

const hours = calendarSettingsSchema.parse({
  hours: {
    mon: { ranges: [{ start: '10:00', end: '12:00' }] },
    tue: {
      ranges: [
        { start: '10:00', end: '12:00' },
        { start: '13:00', end: '15:00' },
      ],
    },
    wed: { closed: true },
    // Thursday: open, no hours given.
  },
}).hours

let nextId = 100
function entry(values: Record<string, unknown>): CalendarEntry {
  nextId += 1
  return { ...calendarEntryInputSchema.parse(values), id: nextId, createdAt: '', updatedAt: '' }
}

function booked(values: Partial<BookedTime>): BookedTime {
  return {
    formId: 1,
    staffId: null,
    calendarEntryId: null,
    startDate: MON,
    endDate: MON,
    startTime: null,
    endTime: null,
    quantity: 1,
    ...values,
  }
}

function input(
  settings: Record<string, unknown>,
  rest: Partial<Omit<AvailabilityInput, 'settings'>> = {},
): AvailabilityInput {
  return {
    formId: 1,
    settings: bookingSettingsSchema.parse(settings),
    calendar: { hours },
    entries: [],
    staff: [],
    bookings: [],
    from: MON,
    to: MON,
    now: '2026-12-01T09:00',
    ...rest,
  }
}

const starts = (day: { slots: { start: string }[] } | undefined) =>
  day?.slots.map((slot) => slot.start)

describe('slot availability', () => {
  it('offers start times inside the hours and counts the busiest moment', () => {
    const days = bookingAvailability(
      input(
        { durationMinutes: 60, intervalMinutes: 30, capacity: 2 },
        {
          bookings: [
            booked({ startTime: '10:00', endTime: '11:00' }),
            booked({ startTime: '11:00', endTime: '12:00' }),
            // Another form's booking takes none of this form's places.
            booked({ formId: 2, startTime: '10:00', endTime: '12:00', quantity: 5 }),
          ],
        },
      ),
    )
    expect(days).toEqual([
      {
        date: MON,
        unavailable: null,
        total: 6,
        remaining: 3,
        slots: [
          { start: '10:00', end: '11:00', total: 2, remaining: 1, staffIds: [] },
          // Overlaps both bookings, but never both at once.
          { start: '10:30', end: '11:30', total: 2, remaining: 1, staffIds: [] },
          { start: '11:00', end: '12:00', total: 2, remaining: 1, staffIds: [] },
        ],
        events: [],
      },
    ])
  })

  it('follows special hours, closed days and days without hours', () => {
    const days = bookingAvailability(
      input(
        { durationMinutes: 60, intervalMinutes: 60 },
        {
          entries: [
            entry({
              kind: 'hours',
              startDate: MON,
              endDate: MON,
              startTime: '13:00',
              endTime: '14:30',
            }),
            entry({ kind: 'closed', title: '棚卸し', startDate: TUE, endDate: TUE }),
          ],
          to: THU,
        },
      ),
    )
    expect(days.map((day) => [day.date, day.unavailable, starts(day)])).toEqual([
      [MON, null, ['13:00']],
      [TUE, 'closed', []],
      [WED, 'closed', []],
      [THU, 'no-hours', []],
    ])
  })

  it('stops before the lead time, and does not reach past the horizon', () => {
    const days = bookingAvailability(
      input(
        { durationMinutes: 30, intervalMinutes: 30, leadHours: 2, horizonDays: 7 },
        { from: '2026-12-06', to: '2026-12-15', now: `${MON}T09:30` },
      ),
    )
    const byDate = new Map(days.map((day) => [day.date, day]))
    expect(byDate.get('2026-12-06')?.unavailable).toBe('ended')
    expect(starts(byDate.get(MON))).toEqual(['11:30'])
    expect(starts(byDate.get('2026-12-14'))).toEqual(['10:00', '10:30', '11:00', '11:30'])
    expect(byDate.get('2026-12-15')?.unavailable).toBe('beyond')

    const late = bookingAvailability(
      input({ durationMinutes: 30, intervalMinutes: 30, leadHours: 2 }, { now: `${MON}T10:30` }),
    )
    expect(late[0]?.unavailable).toBe('ended')
  })
})

describe('slot availability with staff', () => {
  const staff: AvailabilityStaff[] = [
    // Works the shop's hours on Monday (no ranges given), off on Tuesday.
    { id: 1, sortOrder: 2, active: true, hours: hoursOf({ tue: { closed: true } }) },
    {
      id: 2,
      sortOrder: 1,
      active: true,
      hours: hoursOf({
        mon: { ranges: [{ start: '11:00', end: '15:00' }] },
        thu: { ranges: [{ start: '09:00', end: '10:00' }] },
      }),
    },
    { id: 3, sortOrder: 0, active: false, hours: null },
    { id: 4, sortOrder: 3, active: true, hours: hoursOf({ mon: { closed: true } }) },
    // Not offered by the form.
    { id: 5, sortOrder: 0, active: true, hours: null },
  ]
  const settings = {
    staffMode: 'choose',
    staffIds: [1, 2, 3, 4],
    durationMinutes: 60,
    intervalMinutes: 60,
  }

  function hoursOf(days: Record<string, unknown>) {
    return calendarSettingsSchema.parse({ hours: days }).hours
  }

  it('offers the staff who work then and are free, in display order', () => {
    const days = bookingAvailability(
      input(settings, {
        staff,
        // Booked through another form: still busy.
        bookings: [booked({ formId: 2, staffId: 1, startTime: '10:00', endTime: '11:00' })],
        to: THU,
      }),
    )
    expect(days[0]).toEqual({
      date: MON,
      unavailable: null,
      total: 3,
      remaining: 2,
      slots: [
        { start: '10:00', end: '11:00', total: 1, remaining: 0, staffIds: [] },
        { start: '11:00', end: '12:00', total: 2, remaining: 2, staffIds: [2, 1] },
      ],
      events: [],
    })
    // Tuesday: staff 1 is off; staff 2 and 4 have no Tuesday hours, so work the shop's.
    expect(days[1]?.slots.map((slot) => [slot.start, slot.staffIds])).toEqual([
      ['10:00', [2, 4]],
      ['11:00', [2, 4]],
      ['13:00', [2, 4]],
      ['14:00', [2, 4]],
    ])
    // Thursday: the shop gives no hours, so staff 2's own hours stand alone.
    expect(days[3]?.slots.map((slot) => [slot.start, slot.staffIds])).toEqual([['09:00', [2]]])
  })

  it('says why nobody can be booked', () => {
    const days = bookingAvailability(
      input({ ...settings, staffIds: [1] }, { staff, from: TUE, to: THU }),
    )
    expect(days.map((day) => day.unavailable)).toEqual(['none', 'closed', 'no-hours'])
  })
})

describe('day and event availability', () => {
  it('counts the units booked on each day of a stay', () => {
    const days = bookingAvailability(
      input(
        { mode: 'day', capacity: 3, maxDays: 3, leadHours: 0 },
        {
          bookings: [
            booked({ startDate: MON, endDate: TUE, quantity: 2 }),
            booked({ formId: 2, startDate: MON, endDate: THU, quantity: 3 }),
          ],
          to: THU,
        },
      ),
    )
    expect(days.map((day) => [day.date, day.unavailable, day.remaining])).toEqual([
      [MON, null, 1],
      [TUE, null, 1],
      [WED, 'closed', 0],
      [THU, null, 3],
    ])

    // A day starts when the shop opens, or at midnight without hours.
    const late = bookingAvailability(
      input({ mode: 'day', leadHours: 0 }, { now: `${MON}T10:30`, to: THU }),
    )
    expect(late.map((day) => day.unavailable)).toEqual(['ended', null, 'closed', null])
  })

  it('lists the events this form takes bookings for, with the places left', () => {
    const evening = entry({
      kind: 'event',
      title: '夜の教室',
      startDate: MON,
      endDate: MON,
      allDay: false,
      startTime: '18:00',
      endTime: '20:00',
      bookingFormId: 1,
      capacity: 10,
    })
    const morning = entry({
      kind: 'event',
      title: '朝の教室',
      startDate: MON,
      endDate: MON,
      allDay: false,
      startTime: '09:00',
      bookingFormId: 1,
      capacity: 4,
    })
    const other = entry({
      kind: 'event',
      title: '別のフォーム',
      startDate: MON,
      endDate: MON,
      bookingFormId: 2,
      capacity: 5,
    })
    const days = bookingAvailability(
      input(
        { mode: 'event', leadHours: 2 },
        {
          entries: [evening, morning, other],
          bookings: [
            booked({ calendarEntryId: evening.id, quantity: 3 }),
            // Made before the event moved to this form: still a seat taken.
            booked({ formId: 9, calendarEntryId: evening.id }),
          ],
          now: `${MON}T08:00`,
          to: TUE,
        },
      ),
    )
    expect(days[0]).toMatchObject({
      unavailable: null,
      total: 10,
      remaining: 6,
      events: [{ entryId: evening.id, title: '夜の教室', startTime: '18:00', remaining: 6 }],
    })
    expect(days[1]?.unavailable).toBe('none')
  })
})

describe('resolveChoice', () => {
  const choice = (values: Record<string, unknown>) => bookingChoiceSchema.parse(values)

  it('settles a slot, with or without staff', () => {
    const settings = bookingSettingsSchema.parse({
      durationMinutes: 60,
      intervalMinutes: 30,
      capacity: 2,
      maxQuantity: 3,
    })
    const days = bookingAvailability({
      ...input({}),
      settings,
      bookings: [booked({ startTime: '10:00', endTime: '11:00' })],
    })
    expect(resolveChoice(days, settings, choice({ date: MON, time: '10:30' }))).toEqual({
      ok: true,
      booking: {
        startDate: MON,
        endDate: MON,
        startTime: '10:30',
        endTime: '11:30',
        staffId: null,
        calendarEntryId: null,
        quantity: 1,
      },
    })
    expect(
      resolveChoice(days, settings, choice({ date: MON, time: '10:30', quantity: 2 })),
    ).toEqual({ ok: false, problem: 'full' })
    expect(
      resolveChoice(days, settings, choice({ date: MON, time: '10:30', quantity: 4 })),
    ).toEqual({ ok: false, problem: 'invalid' })
    expect(resolveChoice(days, settings, choice({ date: MON, time: '10:15' }))).toEqual({
      ok: false,
      problem: 'unavailable',
    })
    expect(resolveChoice(days, settings, choice({ date: MON }))).toEqual({
      ok: false,
      problem: 'invalid',
    })

    const withStaff = bookingSettingsSchema.parse({
      staffMode: 'choose',
      staffIds: [1, 2],
      durationMinutes: 60,
      intervalMinutes: 60,
    })
    const staffDays = bookingAvailability({
      ...input({}),
      settings: withStaff,
      staff: [
        { id: 1, sortOrder: 1, active: true, hours: null },
        { id: 2, sortOrder: 0, active: true, hours: null },
        { id: 3, sortOrder: 0, active: true, hours: null },
      ],
      bookings: [booked({ staffId: 2, startTime: '10:00', endTime: '11:00' })],
    })
    const staffOf = (values: Record<string, unknown>) => {
      const result = resolveChoice(staffDays, withStaff, choice({ date: MON, ...values }))
      return result.ok ? result.booking.staffId : result.problem
    }
    expect(staffOf({ time: '11:00', staff: 'any' })).toBe(2)
    expect(staffOf({ time: '10:00' })).toBe(1)
    expect(staffOf({ time: '10:00', staff: '2' })).toBe('full')
    expect(staffOf({ time: '10:00', staff: '3' })).toBe('unavailable')
  })

  it('settles a stay and an event seat', () => {
    const settings = bookingSettingsSchema.parse({
      mode: 'day',
      capacity: 2,
      maxDays: 3,
      maxQuantity: 2,
      leadHours: 0,
    })
    const range = choiceRange({ date: MON, days: 3 }, settings)
    expect(range).toEqual({ from: MON, to: WED })
    const days = bookingAvailability({
      ...input({}),
      settings,
      bookings: [booked({ startDate: TUE, endDate: TUE })],
      from: MON,
      to: THU,
    })
    const stay = (values: Record<string, unknown>) => {
      const result = resolveChoice(days, settings, choice({ date: MON, ...values }))
      return result.ok ? [result.booking.startDate, result.booking.endDate] : result.problem
    }
    expect(stay({ days: 2 })).toEqual([MON, TUE])
    expect(stay({ days: 2, quantity: 2 })).toBe('full')
    expect(stay({ days: 3 })).toBe('unavailable')
    expect(stay({ days: 4 })).toBe('invalid')

    const event = entry({
      kind: 'event',
      title: '教室',
      startDate: MON,
      endDate: MON,
      bookingFormId: 1,
      capacity: 3,
    })
    const eventSettings = bookingSettingsSchema.parse({ mode: 'event', maxQuantity: 5 })
    const eventDays = bookingAvailability({
      ...input({}),
      settings: eventSettings,
      entries: [event],
      bookings: [booked({ calendarEntryId: event.id, quantity: 2 })],
    })
    const seat = (values: Record<string, unknown>) => {
      const result = resolveChoice(eventDays, eventSettings, choice({ date: MON, ...values }))
      return result.ok ? result.booking.calendarEntryId : result.problem
    }
    expect(seat({ event: event.id })).toBe(event.id)
    expect(seat({ event: event.id, quantity: 2 })).toBe('full')
    expect(seat({ event: 99_999 })).toBe('unavailable')
    expect(seat({})).toBe('invalid')
  })
})

describe('site wall clock', () => {
  it('reads the time in the site time zone and moves it', () => {
    const now = new Date('2026-12-01T15:30:00Z')
    expect(nowIn('Asia/Tokyo', now)).toBe('2026-12-02T00:30')
    expect(nowIn('Nowhere/Unknown', now)).toBe('2026-12-01T15:30')
    expect(addMinutes('2026-12-31T23:30', 45)).toBe('2027-01-01T00:15')
  })
})
