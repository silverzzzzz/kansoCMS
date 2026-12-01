import {
  calendarEntryInputSchema,
  createFormSchema,
  MAX_STAFF,
  staffInputSchema,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const noTurnstile = { turnstileAvailable: false }

const FIELDS = [{ type: 'text', name: 'name', label: 'お名前', required: true }]

function bookingForm(slug: string, booking: Record<string, unknown> | undefined = undefined) {
  return createFormSchema.parse({
    slug,
    name: slug,
    fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
    kind: 'booking',
    booking,
  })
}

describe('staff', () => {
  let site: TestKanso

  beforeEach(() => {
    site = createTestKanso()
  })
  afterEach(() => site.close())

  it('lists staff in display order and keeps names unique', async () => {
    const sato = await site.kanso.staff.create(
      staffInputSchema.parse({ name: '佐藤', sortOrder: 2 }),
    )
    await site.kanso.staff.create(
      staffInputSchema.parse({
        name: '鈴木',
        sortOrder: 1,
        hours: { mon: { ranges: [{ start: '10:00', end: '15:00' }] } },
      }),
    )
    const list = await site.kanso.staff.list()
    expect(list.map((member) => member.name)).toEqual(['鈴木', '佐藤'])
    expect(list[0]?.hours?.mon.ranges).toEqual([{ start: '10:00', end: '15:00' }])
    expect(list[1]?.hours).toBeNull()

    await expect(
      site.kanso.staff.create(staffInputSchema.parse({ name: '佐藤' })),
    ).rejects.toMatchObject({ code: 'conflict' })
    await expect(
      site.kanso.staff.update(sato.id, staffInputSchema.parse({ name: '鈴木' })),
    ).rejects.toMatchObject({ code: 'conflict' })

    const renamed = await site.kanso.staff.update(
      sato.id,
      staffInputSchema.parse({ name: '佐藤 花子', active: false }),
    )
    expect(renamed).toMatchObject({ name: '佐藤 花子', active: false })
    expect((await site.kanso.staff.delete(sato.id)).name).toBe('佐藤 花子')
    await expect(site.kanso.staff.get(sato.id)).rejects.toMatchObject({ code: 'not_found' })
  })

  it(`stops at ${MAX_STAFF} people`, async () => {
    for (let index = 0; index < MAX_STAFF; index += 1) {
      await site.kanso.staff.create(staffInputSchema.parse({ name: `担当 ${index}` }))
    }
    await expect(
      site.kanso.staff.create(staffInputSchema.parse({ name: 'もう 1 人' })),
    ).rejects.toMatchObject({ code: 'validation' })
  })
})

describe('booking forms', () => {
  let site: TestKanso

  beforeEach(() => {
    site = createTestKanso()
  })
  afterEach(() => site.close())

  it('are contact forms unless made as booking forms, which get default settings', async () => {
    const contact = await site.kanso.forms.create(
      createFormSchema.parse({ slug: 'contact', name: 'お問い合わせ', fields: FIELDS }),
      noTurnstile,
    )
    expect(contact).toMatchObject({ kind: 'contact', bookingJson: null })

    const reserve = await site.kanso.forms.create(bookingForm('reserve'), noTurnstile)
    expect(reserve.kind).toBe('booking')
    expect(reserve.bookingJson).toMatchObject({ mode: 'slot', durationMinutes: 60 })

    const list = await site.kanso.forms.list()
    // In name order.
    expect(list.map((form) => [form.slug, form.kind, form.bookingMode])).toEqual([
      ['reserve', 'booking', 'slot'],
      ['contact', 'contact', null],
    ])

    // Back to a contact form: the settings go.
    const plain = await site.kanso.forms.update(reserve.id, { kind: 'contact' }, noTurnstile)
    expect(plain).toMatchObject({ kind: 'contact', bookingJson: null })
    // Other changes leave the kind alone.
    const renamed = await site.kanso.forms.update(contact.id, { name: '問い合わせ' }, noTurnstile)
    expect(renamed.kind).toBe('contact')
  })

  it('offer only staff that exist, and someone when visitors choose', async () => {
    const sato = await site.kanso.staff.create(staffInputSchema.parse({ name: '佐藤' }))
    const form = await site.kanso.forms.create(
      bookingForm('cut', { staffMode: 'choose', staffIds: [sato.id, 999] }),
      noTurnstile,
    )
    expect(form.bookingJson?.staffIds).toEqual([sato.id])

    await site.kanso.staff.delete(sato.id)
    await expect(
      site.kanso.forms.update(
        form.id,
        { booking: { ...(form.bookingJson ?? ({} as never)), staffIds: [sato.id] } },
        noTurnstile,
      ),
    ).rejects.toMatchObject({
      code: 'validation',
      details: [{ path: 'booking.staffIds', message: 'Choose at least one staff member' }],
    })
  })

  it('take event bookings only when made for events, and let go of them', async () => {
    const slots = await site.kanso.forms.create(bookingForm('slots'), noTurnstile)
    const events = await site.kanso.forms.create(
      bookingForm('events', { mode: 'event' }),
      noTurnstile,
    )
    const values = (bookingFormId: number) =>
      calendarEntryInputSchema.parse({
        kind: 'event',
        title: '教室',
        startDate: '2026-12-24',
        endDate: '2026-12-24',
        bookingFormId,
        capacity: 8,
      })
    await expect(site.kanso.calendar.create(values(slots.id))).rejects.toMatchObject({
      code: 'validation',
      details: [{ path: 'bookingFormId' }],
    })
    await expect(site.kanso.calendar.create(values(12345))).rejects.toMatchObject({
      code: 'validation',
    })
    const entry = await site.kanso.calendar.create(values(events.id))
    expect(entry).toMatchObject({ bookingFormId: events.id, capacity: 8 })

    // Still for events after an unrelated change.
    await site.kanso.forms.update(events.id, { name: '教室の予約' }, noTurnstile)
    expect((await site.kanso.calendar.get(entry.id)).bookingFormId).toBe(events.id)

    // No longer for events: the event stops pointing at it.
    await site.kanso.forms.update(
      events.id,
      { booking: { ...(events.bookingJson ?? ({} as never)), mode: 'day' } },
      noTurnstile,
    )
    expect(await site.kanso.calendar.get(entry.id)).toMatchObject({
      bookingFormId: null,
      capacity: null,
    })

    // Deleting the form does the same.
    const again = await site.kanso.forms.create(
      bookingForm('events-2', { mode: 'event' }),
      noTurnstile,
    )
    const linked = await site.kanso.calendar.create(values(again.id))
    await site.kanso.forms.delete(again.id)
    expect((await site.kanso.calendar.get(linked.id)).bookingFormId).toBeNull()
  })
})
