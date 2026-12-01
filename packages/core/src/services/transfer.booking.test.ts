import {
  calendarEntryInputSchema,
  createFormSchema,
  type ExportBundle,
  importBundleSchema,
  staffInputSchema,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const adminImport = {
  allowRawHtml: true,
  userId: null,
  canImportSettings: true,
  turnstileAvailable: false,
}
const noTurnstile = { turnstileAvailable: false }

const FIELDS = [{ type: 'text', name: 'name', label: 'お名前', required: true }]
const range = { from: '2026-12-01', to: '2026-12-31' }

function bundleOf(input: Record<string, unknown>): ExportBundle {
  return importBundleSchema.parse({ version: 1, exportedAt: '2026-12-01T00:00:00.000Z', ...input })
}

describe('bookings in export and import', () => {
  let source: TestKanso
  let target: TestKanso

  beforeEach(() => {
    source = createTestKanso()
    target = createTestKanso()
  })
  afterEach(() => {
    source.close()
    target.close()
  })

  it('carries staff, booking forms and the events they take, once', async () => {
    const sato = await source.kanso.staff.create(
      staffInputSchema.parse({
        name: '佐藤',
        sortOrder: 1,
        hours: { tue: { closed: true } },
      }),
    )
    const suzuki = await source.kanso.staff.create(staffInputSchema.parse({ name: '鈴木' }))
    await source.kanso.forms.create(
      createFormSchema.parse({
        slug: 'cut',
        name: 'カットの予約',
        fields: FIELDS,
        kind: 'booking',
        booking: { staffMode: 'choose', staffIds: [suzuki.id, sato.id], durationMinutes: 45 },
      }),
      noTurnstile,
    )
    const classes = await source.kanso.forms.create(
      createFormSchema.parse({
        slug: 'class',
        name: '教室の予約',
        fields: FIELDS,
        kind: 'booking',
        booking: { mode: 'event', maxQuantity: 3 },
      }),
      noTurnstile,
    )
    await source.kanso.calendar.create(
      calendarEntryInputSchema.parse({
        kind: 'event',
        title: '料理教室',
        startDate: '2026-12-20',
        endDate: '2026-12-20',
        bookingFormId: classes.id,
        capacity: 12,
      }),
    )

    const exported = await source.kanso.transfer.export({ settings: false })
    expect(exported.staff.map((member) => member.name)).toEqual(['鈴木', '佐藤'])
    const cut = exported.forms.find((form) => form.slug === 'cut')
    expect(cut?.booking).toMatchObject({ staffMode: 'choose', staff: ['鈴木', '佐藤'] })
    expect(cut?.booking).not.toHaveProperty('staffIds')
    expect(exported.calendar[0]).toMatchObject({ bookingForm: 'class', capacity: 12 })

    // Ids differ on the other site: someone is already there.
    await target.kanso.staff.create(staffInputSchema.parse({ name: '田中' }))
    const first = await target.kanso.transfer.import(
      importBundleSchema.parse(exported),
      adminImport,
    )
    expect(first.warnings).toEqual([])
    expect(first.created).toBe(5) // two staff, two forms, one event

    const staff = await target.kanso.staff.list()
    const idOf = (name: string) => staff.find((member) => member.name === name)?.id
    expect(staff.find((member) => member.name === '佐藤')?.hours?.tue.closed).toBe(true)
    const forms = await target.kanso.forms.list()
    const cutForm = await target.kanso.forms.get(forms.find((form) => form.slug === 'cut')?.id ?? 0)
    expect(cutForm.bookingJson).toMatchObject({
      staffMode: 'choose',
      staffIds: [idOf('鈴木'), idOf('佐藤')],
      durationMinutes: 45,
    })
    const [event] = await target.kanso.calendar.list(range)
    expect(event).toMatchObject({
      bookingFormId: forms.find((form) => form.slug === 'class')?.id,
      capacity: 12,
    })

    // The same file again changes nothing, and reads no ids back.
    target.resetQueries()
    const again = await target.kanso.transfer.import(
      importBundleSchema.parse(exported),
      adminImport,
    )
    expect(again).toMatchObject({ created: 0, updated: 0, skipped: 5 })
    expect(await target.kanso.calendar.list(range)).toHaveLength(1)
    expect(target.queries()).toBeLessThanOrEqual(10)
  })

  it('leaves out staff and links it cannot resolve', async () => {
    const report = await target.kanso.transfer.import(
      bundleOf({
        forms: [
          {
            slug: 'cut',
            name: 'カット',
            fields: FIELDS,
            kind: 'booking',
            booking: { staffMode: 'choose', staff: ['いない人'] },
          },
          { slug: 'contact', name: 'お問い合わせ', fields: FIELDS },
          {
            slug: 'broken',
            name: '壊れた',
            fields: FIELDS,
            kind: 'booking',
            booking: { mode: 'x' },
          },
        ],
        calendar: [
          {
            kind: 'event',
            title: '教室',
            startDate: '2026-12-20',
            endDate: '2026-12-20',
            bookingForm: 'contact',
            capacity: 5,
          },
        ],
      }),
      adminImport,
    )
    expect(report.created).toBe(3)
    expect(report.skipped).toBe(1)
    expect(report.warnings).toEqual([
      'forms[cut]: staff member "いない人" is not in this site; left out',
      'forms[cut]: no staff to choose from; visitors will not choose staff',
      expect.stringMatching(/^forms\[broken\]: /),
      'calendar[0] (2026-12-20 教室): form "contact" does not take event bookings here; imported without bookings',
    ])
    const cut = (await target.kanso.forms.list()).find((form) => form.slug === 'cut')
    expect((await target.kanso.forms.get(cut?.id ?? 0)).bookingJson).toMatchObject({
      staffMode: 'none',
      staffIds: [],
    })
    expect((await target.kanso.calendar.list(range))[0]).toMatchObject({
      bookingFormId: null,
      capacity: null,
    })
  })
})
