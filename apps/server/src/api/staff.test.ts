import type { StaffMember } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

describe('staff API', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp()
  })
  afterEach(() => test.close())

  it('lets editors manage staff and read keys only read them', async () => {
    expect((await test.request('/api/v1/staff')).status).toBe(401)
    const read = await test.kanso.auth.createApiKey({ name: 'site', scope: 'read' })
    const headers = { 'x-api-key': read.key }
    expect((await test.request('/api/v1/staff', { headers })).status).toBe(200)
    expect(
      (await test.request('/api/v1/staff', { method: 'POST', json: { name: '佐藤' }, headers }))
        .status,
    ).toBe(403)

    await test.signIn({ role: 'editor' })
    const created = await test.request('/api/v1/staff', {
      method: 'POST',
      json: { name: '佐藤', hours: { sat: { closed: true } } },
    })
    expect(created.status).toBe(201)
    const { item } = await json<{ item: StaffMember }>(created)
    expect(item).toMatchObject({ name: '佐藤', active: true })
    expect(item.hours?.sat.closed).toBe(true)

    expect(
      (await test.request('/api/v1/staff', { method: 'POST', json: { name: '佐藤' } })).status,
    ).toBe(409)
    const updated = await test.request(`/api/v1/staff/${item.id}`, {
      method: 'PUT',
      json: { name: '佐藤', description: '店長', hours: null },
    })
    expect((await json<{ item: StaffMember }>(updated)).item).toMatchObject({
      description: '店長',
      hours: null,
    })
    expect((await test.request(`/api/v1/staff/${item.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await test.request(`/api/v1/staff/${item.id}`)).status).toBe(404)

    const summaries = (await test.kanso.activity.list(10)).map((row) => row.summary)
    expect(summaries).toEqual([
      '担当者「佐藤」を削除',
      '担当者「佐藤」を更新',
      '担当者「佐藤」を追加',
    ])
  })

  it('takes booking settings with a form', async () => {
    await test.signIn()
    const response = await test.request('/api/v1/forms', {
      method: 'POST',
      json: {
        slug: 'reserve',
        name: '予約',
        fields: [{ type: 'text', name: 'name', label: 'お名前', required: true }],
        kind: 'booking',
        booking: { mode: 'slot', staffMode: 'choose' },
      },
    })
    expect(response.status).toBe(400)
    const body = await json<{ error: { details: { path: string; message: string }[] } }>(response)
    expect(body.error.details).toEqual([
      { path: 'booking.staffIds', message: 'Choose at least one staff member' },
    ])
  })
})
