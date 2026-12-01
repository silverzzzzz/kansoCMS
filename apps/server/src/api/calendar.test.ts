import type { CalendarEntry } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

const event = {
  kind: 'event',
  title: 'クリスマス会',
  startDate: '2026-12-24',
  endDate: '2026-12-24',
  allDay: false,
  startTime: '18:00',
  endTime: '20:00',
  description: '予約不要です。',
  url: '/events/xmas',
}

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

describe('calendar API', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  it('needs a session or a key, and write access to change entries', async () => {
    expect(
      (await test.request('/api/v1/calendar/entries?from=2026-12-01&to=2026-12-31')).status,
    ).toBe(401)
    const read = await test.kanso.auth.createApiKey({ name: 'site', scope: 'read' })
    const headers = { 'x-api-key': read.key }
    expect(
      (await test.request('/api/v1/calendar/entries?from=2026-12-01&to=2026-12-31', { headers }))
        .status,
    ).toBe(200)
    expect(
      (await test.request('/api/v1/calendar/entries', { method: 'POST', json: event, headers }))
        .status,
    ).toBe(403)

    // Editors manage entries; only administrators change the settings.
    await test.signIn({ role: 'editor' })
    expect(
      (await test.request('/api/v1/calendar/entries', { method: 'POST', json: event })).status,
    ).toBe(201)
    expect((await test.request('/api/v1/calendar')).status).toBe(200)
    expect(
      (await test.request('/api/v1/settings/calendar', { method: 'PUT', json: { enabled: true } }))
        .status,
    ).toBe(403)
  })

  it('creates, reads, updates and deletes an entry, and logs each step', async () => {
    await test.signIn()
    const created = await test.request('/api/v1/calendar/entries', { method: 'POST', json: event })
    expect(created.status).toBe(201)
    const { item } = await json<{ item: CalendarEntry }>(created)
    expect(item).toMatchObject({
      kind: 'event',
      title: 'クリスマス会',
      startTime: '18:00',
      endTime: '20:00',
      published: true,
    })

    const fetched = await json<{ item: CalendarEntry }>(
      await test.request(`/api/v1/calendar/entries/${item.id}`),
    )
    expect(fetched.item).toEqual(item)

    const updated = await test.request(`/api/v1/calendar/entries/${item.id}`, {
      method: 'PUT',
      json: { ...event, allDay: true, published: false },
    })
    expect(updated.status).toBe(200)
    expect((await json<{ item: CalendarEntry }>(updated)).item).toMatchObject({
      allDay: true,
      startTime: null,
      endTime: null,
      published: false,
    })

    expect(
      (await test.request(`/api/v1/calendar/entries/${item.id}`, { method: 'DELETE' })).status,
    ).toBe(200)
    expect((await test.request(`/api/v1/calendar/entries/${item.id}`)).status).toBe(404)
    const summaries = (await test.kanso.activity.list(10)).map((row) => row.summary)
    expect(summaries).toEqual([
      '予定「クリスマス会」(12/24)を削除',
      '予定「クリスマス会」(12/24)を更新',
      '予定「クリスマス会」(12/24)を作成',
    ])
  })

  it('explains what is wrong with an entry', async () => {
    await test.signIn()
    const response = await test.request('/api/v1/calendar/entries', {
      method: 'POST',
      json: { kind: 'event', startDate: '2026-12-24', endDate: '2026-12-23' },
    })
    expect(response.status).toBe(400)
    const body = await json<{ error: { details: { path: string }[] } }>(response)
    expect(body.error.details.map((detail) => detail.path).sort()).toEqual(['endDate', 'title'])
    expect(
      (await test.request('/api/v1/calendar/entries/999', { method: 'PUT', json: event })).status,
    ).toBe(404)
  })

  it('returns the entries that touch the period, in order, in one query', async () => {
    await test.signIn()
    const entries = [
      { kind: 'closed', title: '年末年始', startDate: '2026-12-29', endDate: '2027-01-03' },
      { ...event, title: '夜', startDate: '2026-12-10', endDate: '2026-12-10', startTime: '19:00' },
      { kind: 'event', title: '終日', startDate: '2026-12-10', endDate: '2026-12-10' },
      { kind: 'event', title: '先月', startDate: '2026-11-10', endDate: '2026-11-10' },
      { kind: 'event', title: '月またぎ', startDate: '2026-11-30', endDate: '2026-12-01' },
    ]
    for (const entry of entries) {
      expect(
        (await test.request('/api/v1/calendar/entries', { method: 'POST', json: entry })).status,
      ).toBe(201)
    }
    test.resetQueries()
    const response = await test.request('/api/v1/calendar/entries?from=2026-12-01&to=2026-12-31')
    const titles = (await json<{ items: CalendarEntry[] }>(response)).items.map(
      (item) => item.title,
    )
    expect(titles).toEqual(['月またぎ', '終日', '夜', '年末年始'])
    // Session lookup plus the list.
    expect(test.queries()).toBeLessThanOrEqual(3)

    expect(
      (await test.request('/api/v1/calendar/entries?from=2026-01-01&to=2027-12-31')).status,
    ).toBe(400)
    expect((await test.request('/api/v1/calendar/entries?from=2026-12-01')).status).toBe(400)
  })

  it('leaves unpublished entries out when asked to', async () => {
    await test.kanso.calendar.create({
      kind: 'event',
      title: '下書き',
      description: '',
      startDate: '2026-12-24',
      endDate: '2026-12-24',
      allDay: true,
      startTime: null,
      endTime: null,
      url: null,
      published: false,
      bookingFormId: null,
      capacity: null,
    })
    const range = { from: '2026-12-01', to: '2026-12-31' }
    expect(await test.kanso.calendar.list(range)).toHaveLength(1)
    expect(await test.kanso.calendar.list(range, { publishedOnly: true })).toHaveLength(0)
  })

  it('keeps the settings, off by default', async () => {
    await test.signIn()
    const before = await json<{ settings: { enabled: boolean } }>(
      await test.request('/api/v1/calendar'),
    )
    expect(before.settings.enabled).toBe(false)

    const saved = await test.request('/api/v1/settings/calendar', {
      method: 'PUT',
      json: {
        enabled: true,
        weekStartsOn: 'mon',
        hours: { wed: { closed: true }, thu: { ranges: [{ start: '10:00', end: '19:00' }] } },
      },
    })
    expect(saved.status).toBe(200)
    const after = await json<{
      settings: { enabled: boolean; weekStartsOn: string; hours: Record<string, unknown> }
    }>(await test.request('/api/v1/calendar'))
    expect(after.settings).toMatchObject({ enabled: true, weekStartsOn: 'mon' })
    expect(after.settings.hours.wed).toEqual({ closed: true, ranges: [] })
    expect(after.settings.hours.mon).toEqual({ closed: false, ranges: [] })

    const invalid = await test.request('/api/v1/settings/calendar', {
      method: 'PUT',
      json: { hours: { thu: { ranges: [{ start: '19:00', end: '10:00' }] } } },
    })
    expect(invalid.status).toBe(400)
  })
})
