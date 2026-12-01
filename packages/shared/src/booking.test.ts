import { describe, expect, it } from 'vitest'
import { bookingSettingsSchema, minutesOf, staffInputSchema, timeOf } from './booking.ts'
import { createFormSchema } from './forms.ts'
import { importBundleSchema, splitBundle } from './transfer.ts'

const FIELDS = [{ type: 'text', name: 'name', label: 'お名前', required: true }]

describe('booking settings', () => {
  it('starts as hourly slots for one person, confirmed at once', () => {
    expect(bookingSettingsSchema.parse({})).toEqual({
      mode: 'slot',
      durationMinutes: 60,
      intervalMinutes: 30,
      capacity: 1,
      staffMode: 'none',
      staffIds: [],
      maxDays: 1,
      maxQuantity: 1,
      quantityLabel: '',
      leadHours: 2,
      horizonDays: 60,
      cancelHours: 24,
      approval: 'auto',
    })
  })

  it('needs someone to choose when visitors choose staff', () => {
    const choose = bookingSettingsSchema.safeParse({ staffMode: 'choose' })
    expect(choose.success).toBe(false)
    expect(choose.error?.issues[0]).toMatchObject({
      path: ['staffIds'],
      message: 'Choose at least one staff member',
    })
    // Days and events never use staff, so the list does not matter there.
    expect(bookingSettingsSchema.safeParse({ mode: 'day', staffMode: 'choose' }).success).toBe(true)
    expect(
      bookingSettingsSchema.parse({ staffMode: 'choose', staffIds: [3, 1, 3] }).staffIds,
    ).toEqual([3, 1])
  })

  it('keeps durations, counts and windows within reason', () => {
    for (const values of [
      { durationMinutes: 0 },
      { intervalMinutes: 1 },
      { capacity: 0 },
      { maxDays: 61 },
      { horizonDays: 0 },
      { mode: 'week' },
    ]) {
      expect(bookingSettingsSchema.safeParse(values).success, JSON.stringify(values)).toBe(false)
    }
  })

  it('leaves the kind of a new form to the service', () => {
    const form = createFormSchema.parse({ slug: 'reserve', name: '予約', fields: FIELDS })
    expect(form.kind).toBeUndefined()
    expect(form.booking).toBeUndefined()
  })
})

describe('staff', () => {
  it('works the business hours unless given their own', () => {
    expect(staffInputSchema.parse({ name: ' 佐藤 ' })).toEqual({
      name: '佐藤',
      description: '',
      sortOrder: 0,
      active: true,
      hours: null,
    })
    expect(staffInputSchema.safeParse({ name: '' }).success).toBe(false)
  })
})

describe('times', () => {
  it('converts between HH:MM and minutes', () => {
    expect(minutesOf('09:30')).toBe(570)
    expect(timeOf(570)).toBe('09:30')
    expect(timeOf(24 * 60)).toBe('23:59')
  })
})

describe('booking in a bundle', () => {
  it('sends staff with the forms, before anything refers to them', () => {
    const bundle = importBundleSchema.parse({
      version: 1,
      exportedAt: 'x',
      staff: [{ name: '佐藤' }],
      forms: [
        {
          slug: 'reserve',
          name: '予約',
          fields: FIELDS,
          kind: 'booking',
          booking: { staffMode: 'choose', staff: ['佐藤'] },
        },
      ],
      calendar: [
        {
          kind: 'event',
          title: '教室',
          startDate: '2026-12-24',
          endDate: '2026-12-24',
          bookingForm: 'reserve',
          capacity: 10,
        },
      ],
    })
    const [first, ...rest] = splitBundle(bundle)
    expect(rest).toEqual([])
    expect(first?.staff).toHaveLength(1)
    expect(first?.forms[0]).toMatchObject({ kind: 'booking' })
    expect(first?.calendar[0]).toMatchObject({ bookingForm: 'reserve', capacity: 10 })
    // A staff-only file is not empty.
    expect(
      splitBundle(
        importBundleSchema.parse({ version: 1, exportedAt: 'x', staff: [{ name: 'A' }] }),
      ),
    ).toHaveLength(1)
  })

  it('reads an older file as contact forms and unlinked events', () => {
    const bundle = importBundleSchema.parse({
      version: 1,
      exportedAt: 'x',
      forms: [{ slug: 'contact', name: 'お問い合わせ', fields: FIELDS }],
      calendar: [{ kind: 'closed', startDate: '2026-12-29', endDate: '2027-01-03' }],
    })
    expect(bundle.forms[0]).toMatchObject({ kind: 'contact', booking: null })
    expect(bundle.calendar[0]).toMatchObject({ bookingForm: null, capacity: null })
    expect(bundle.staff).toEqual([])
  })
})
