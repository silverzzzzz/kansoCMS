import { type BookingDetail, type BookingListItem, createFormSchema } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

const MON = '2026-12-07'

describe('bookings API', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  async function booked(approval: 'auto' | 'manual') {
    const form = await test.kanso.forms.create(
      createFormSchema.parse({
        slug: 'consult',
        name: '相談',
        fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
        kind: 'booking',
        booking: { approval },
      }),
      { turnstileAvailable: false },
    )
    const { booking } = await test.kanso.bookings.create(
      form,
      {
        startDate: MON,
        endDate: MON,
        startTime: '10:00',
        endTime: '11:00',
        staffId: null,
        calendarEntryId: null,
        quantity: 1,
      },
      {
        values: { name: '=山田' },
        meta: { ip: null, userAgent: null, referrer: null, country: null },
      },
    )
    return { form, booking }
  }

  it('lets read keys list and export, and editors confirm and cancel', async () => {
    const { form, booking } = await booked('manual')
    const list = `/api/v1/bookings?from=${MON}&to=${MON}`
    expect((await test.request(list)).status).toBe(401)

    const read = await test.kanso.auth.createApiKey({ name: 'site', scope: 'read' })
    const headers = { 'x-api-key': read.key }
    const listed = await json<{ items: BookingListItem[]; truncated: boolean }>(
      await test.request(list, { headers }),
    )
    expect(listed).toMatchObject({
      truncated: false,
      items: [{ code: booking.code, customer: '=山田', formName: '相談', status: 'pending' }],
    })
    const detail = await json<{ item: BookingDetail }>(
      await test.request(`/api/v1/bookings/${booking.id}`, { headers }),
    )
    expect(detail.item.answers).toEqual({ name: '=山田' })

    const csv = await test.request(
      `/api/v1/bookings/export.csv?from=${MON}&to=${MON}&formId=${form.id}`,
      {
        headers,
      },
    )
    expect(csv.headers.get('content-disposition')).toBe(
      `attachment; filename="bookings-consult-${MON}-${MON}.csv"`,
    )
    expect(csv.headers.get('cache-control')).toBe('no-store')
    const text = await csv.text()
    expect(text).toContain(',お名前\r\n')
    // A value that a spreadsheet would run as a formula is defused.
    expect(text).toContain(",'=山田\r\n")

    const confirm = { method: 'PATCH', json: { status: 'confirmed' } }
    expect(
      (await test.request(`/api/v1/bookings/${booking.id}`, { ...confirm, headers })).status,
    ).toBe(403)
    await test.signIn({ role: 'editor' })
    const confirmed = await test.request(`/api/v1/bookings/${booking.id}`, confirm)
    expect((await json<{ item: BookingDetail }>(confirmed)).item.status).toBe('confirmed')
    const cancelled = await test.request(`/api/v1/bookings/${booking.id}`, {
      method: 'PATCH',
      json: { status: 'cancelled' },
    })
    expect((await json<{ item: BookingDetail }>(cancelled)).item.status).toBe('cancelled')
    expect((await test.request(`/api/v1/bookings/${booking.id}`, confirm)).status).toBe(409)

    const summaries = (await test.kanso.activity.list(10)).map((row) => row.summary)
    expect(summaries).toEqual([`予約 ${booking.code} を取り消し`, `予約 ${booking.code} を確定`])
  })

  it('refuses a period that is backwards or too long', async () => {
    await test.signIn()
    expect((await test.request(`/api/v1/bookings?from=${MON}&to=2026-12-01`)).status).toBe(400)
    expect((await test.request(`/api/v1/bookings?from=${MON}&to=2028-02-01`)).status).toBe(400)
    expect((await test.request('/api/v1/bookings?from=2026-02-30&to=2026-03-01')).status).toBe(400)
  })
})
