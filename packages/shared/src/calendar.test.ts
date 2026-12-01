import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  type CalendarEntry,
  calendarDay,
  calendarEntryInputSchema,
  calendarRangeQuerySchema,
  calendarSettingsSchema,
  dayHoursSchema,
  isCalendarDate,
  monthWeeks,
  todayIn,
  weekdayOf,
} from './calendar.ts'

function entry(values: Partial<CalendarEntry> & Pick<CalendarEntry, 'kind'>): CalendarEntry {
  return {
    id: 1,
    title: '',
    description: '',
    startDate: '2026-12-24',
    endDate: '2026-12-24',
    allDay: true,
    startTime: null,
    endTime: null,
    url: null,
    published: true,
    bookingFormId: null,
    capacity: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...values,
  }
}

describe('dates', () => {
  it('accepts only real days', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true)
    for (const value of ['2026-02-29', '2026-13-01', '2026-12-32', '2026-1-01', '26-12-01', '']) {
      expect(isCalendarDate(value), value).toBe(false)
    }
  })

  it('moves by days and months across year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(weekdayOf('2026-12-24')).toBe('thu')
  })

  it("knows today's date in the site's time zone", () => {
    const now = new Date('2026-12-24T16:30:00Z')
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-12-25')
    expect(todayIn('America/New_York', now)).toBe('2026-12-24')
    expect(todayIn('Not/AZone', now)).toBe('2026-12-24')
  })

  it('lays a month out in whole weeks', () => {
    const sunday = monthWeeks('2026-12', 'sun')
    expect(sunday[0]?.[0]).toBe('2026-11-29')
    expect(sunday.at(-1)?.at(-1)).toBe('2027-01-02')
    expect(sunday).toHaveLength(5)
    const monday = monthWeeks('2026-12', 'mon')
    expect(monday[0]?.[0]).toBe('2026-11-30')
    expect(monday.at(-1)?.at(-1)).toBe('2027-01-03')
    // February 2026 starts on a Sunday and fills exactly four weeks.
    expect(monthWeeks('2026-02', 'sun')).toHaveLength(4)
  })
})

describe('settings', () => {
  it('is off by default, with every day open and no hours given', () => {
    const settings = calendarSettingsSchema.parse({})
    expect(settings.enabled).toBe(false)
    expect(settings.weekStartsOn).toBe('sun')
    expect(settings.hours.wed).toEqual({ closed: false, ranges: [] })
  })

  it('wants ranges in order without overlaps', () => {
    const ok = {
      ranges: [
        { start: '10:00', end: '12:00' },
        { start: '13:00', end: '19:00' },
      ],
    }
    expect(dayHoursSchema.safeParse(ok).success).toBe(true)
    const overlapping = {
      ranges: [
        { start: '10:00', end: '14:00' },
        { start: '13:00', end: '19:00' },
      ],
    }
    expect(dayHoursSchema.safeParse(overlapping).success).toBe(false)
    expect(dayHoursSchema.safeParse({ ranges: [{ start: '19:00', end: '10:00' }] }).success).toBe(
      false,
    )
    expect(dayHoursSchema.safeParse({ ranges: [{ start: '24:00', end: '25:00' }] }).success).toBe(
      false,
    )
  })
})

describe('entries', () => {
  const base = { startDate: '2026-12-24', endDate: '2026-12-24' }

  it('needs a title for an event, and a time when it is not all day', () => {
    expect(calendarEntryInputSchema.safeParse({ ...base, kind: 'event' }).success).toBe(false)
    expect(
      calendarEntryInputSchema.safeParse({ ...base, kind: 'event', title: 'X', allDay: false })
        .success,
    ).toBe(false)
    const timed = calendarEntryInputSchema.parse({
      ...base,
      kind: 'event',
      title: '教室',
      allDay: false,
      startTime: '10:00',
    })
    expect(timed).toMatchObject({ allDay: false, startTime: '10:00', endTime: null })
  })

  it('drops times that mean nothing for the kind', () => {
    const closed = calendarEntryInputSchema.parse({
      ...base,
      kind: 'closed',
      allDay: false,
      startTime: '10:00',
      endTime: '12:00',
    })
    expect(closed).toMatchObject({ allDay: true, startTime: null, endTime: null, title: '' })
    const allDay = calendarEntryInputSchema.parse({
      ...base,
      kind: 'event',
      title: 'X',
      startTime: '10:00',
    })
    expect(allDay.startTime).toBeNull()
  })

  it('needs both times, in order, for special hours', () => {
    expect(
      calendarEntryInputSchema.safeParse({ ...base, kind: 'hours', startTime: '10:00' }).success,
    ).toBe(false)
    expect(
      calendarEntryInputSchema.safeParse({
        ...base,
        kind: 'hours',
        startTime: '15:00',
        endTime: '10:00',
      }).success,
    ).toBe(false)
  })

  it('lets a timed event end on a later day at an earlier hour', () => {
    const overnight = calendarEntryInputSchema.safeParse({
      kind: 'event',
      title: '夜通し',
      startDate: '2026-12-31',
      endDate: '2027-01-01',
      allDay: false,
      startTime: '22:00',
      endTime: '02:00',
    })
    expect(overnight.success).toBe(true)
  })

  it('rejects an end before the start and spans of more than a year', () => {
    expect(
      calendarEntryInputSchema.safeParse({
        kind: 'closed',
        startDate: '2026-12-24',
        endDate: '2026-12-23',
      }).success,
    ).toBe(false)
    // 366 days inclusive is the longest; 2026 has 365.
    const span = (endDate: string) =>
      calendarEntryInputSchema.safeParse({ kind: 'closed', startDate: '2026-01-01', endDate })
        .success
    expect(span('2027-01-01')).toBe(true)
    expect(span('2027-01-02')).toBe(false)
  })

  it('accepts paths and http(s) links only', () => {
    const link = (url: string) =>
      calendarEntryInputSchema.safeParse({ ...base, kind: 'event', title: 'X', url }).success
    expect(link('/events/1')).toBe(true)
    expect(link('https://example.com/x')).toBe(true)
    expect(link('javascript:alert(1)')).toBe(false)
    expect(link('//evil.example')).toBe(false)
  })

  it('limits a query to 400 days', () => {
    expect(
      calendarRangeQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success,
    ).toBe(true)
    expect(
      calendarRangeQuerySchema.safeParse({ from: '2026-01-01', to: '2027-03-01' }).success,
    ).toBe(false)
    expect(
      calendarRangeQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success,
    ).toBe(false)
  })
})

describe('a day', () => {
  const settings = calendarSettingsSchema.parse({
    hours: {
      wed: { closed: true },
      thu: { ranges: [{ start: '10:00', end: '19:00' }] },
    },
  })

  it('uses the weekly hours when nothing else applies', () => {
    expect(calendarDay('2026-12-23', settings, [])).toMatchObject({ closed: true, hours: [] })
    expect(calendarDay('2026-12-24', settings, [])).toMatchObject({
      closed: false,
      hours: [{ start: '10:00', end: '19:00' }],
      specialHours: false,
    })
  })

  it('lets a closing entry win over hours, and keeps the events', () => {
    const day = calendarDay('2026-12-24', settings, [
      entry({ id: 2, kind: 'event', title: '夜の部', allDay: false, startTime: '18:00' }),
      entry({
        id: 3,
        kind: 'closed',
        title: '年末休業',
        startDate: '2026-12-20',
        endDate: '2027-01-03',
      }),
      entry({ id: 4, kind: 'event', title: '終日の催し' }),
    ])
    expect(day).toMatchObject({ closed: true, closedReason: '年末休業', hours: [] })
    expect(day.events.map((item) => item.title)).toEqual(['終日の催し', '夜の部'])
  })

  it('replaces the weekly hours with special hours, even on a regular day off', () => {
    const day = calendarDay('2026-12-23', settings, [
      entry({
        kind: 'hours',
        startDate: '2026-12-23',
        endDate: '2026-12-23',
        startTime: '13:00',
        endTime: '17:00',
      }),
    ])
    expect(day).toMatchObject({
      closed: false,
      specialHours: true,
      hours: [{ start: '13:00', end: '17:00' }],
    })
  })

  it('ignores entries that do not cover the day', () => {
    const day = calendarDay('2026-12-24', settings, [
      entry({ kind: 'closed', startDate: '2026-12-25', endDate: '2026-12-26' }),
    ])
    expect(day.closed).toBe(false)
  })
})
