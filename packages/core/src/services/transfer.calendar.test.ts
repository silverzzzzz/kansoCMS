import {
  calendarEntryInputSchema,
  calendarSettingsSchema,
  type ExportBundle,
  importBundleSchema,
  SETTINGS_KEYS,
  splitBundle,
} from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const adminImport = {
  allowRawHtml: true,
  userId: null,
  canImportSettings: true,
  turnstileAvailable: false,
}

function bundleOf(input: Record<string, unknown>): ExportBundle {
  return importBundleSchema.parse({ version: 1, exportedAt: '2026-12-01T00:00:00.000Z', ...input })
}

const event = {
  kind: 'event',
  title: 'クリスマス会',
  startDate: '2026-12-24',
  endDate: '2026-12-24',
  allDay: false,
  startTime: '18:00',
  endTime: '20:00',
  url: '/events/xmas',
  description: '予約不要',
}
const closed = { kind: 'closed', title: '年末年始', startDate: '2026-12-29', endDate: '2027-01-03' }

describe('calendar in export and import', () => {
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

  it('carries the entries and the settings to another site, once', async () => {
    for (const values of [event, closed, { ...event, title: '下書き', published: false }]) {
      await source.kanso.calendar.create(calendarEntryInputSchema.parse(values))
    }
    await source.kanso.settings.set(SETTINGS_KEYS.calendar, calendarSettingsSchema, {
      enabled: true,
      weekStartsOn: 'mon',
      hours: { wed: { closed: true } },
    })

    const exported = await source.kanso.transfer.export({ settings: true })
    expect(exported.calendar.map((item) => item.title)).toEqual([
      'クリスマス会',
      '下書き',
      '年末年始',
    ])
    expect(exported.settings?.calendar).toMatchObject({ enabled: true, weekStartsOn: 'mon' })

    const [part] = splitBundle(importBundleSchema.parse(exported))
    const first = await target.kanso.transfer.import(
      importBundleSchema.parse(exported),
      adminImport,
    )
    expect(first.warnings).toEqual([])
    expect(first.created).toBe(4) // three entries and the calendar settings
    expect(part?.calendar).toHaveLength(3)

    const range = { from: '2026-12-01', to: '2027-01-31' }
    const imported = await target.kanso.calendar.list(range)
    expect(imported.map((item) => [item.title, item.published])).toEqual([
      ['クリスマス会', true],
      ['下書き', false],
      ['年末年始', true],
    ])
    expect(imported[0]).toMatchObject({ startTime: '18:00', endTime: '20:00', url: '/events/xmas' })
    expect((await target.kanso.calendar.settings()).hours.wed.closed).toBe(true)

    // Importing the same file again adds nothing.
    target.resetQueries()
    const again = await target.kanso.transfer.import(
      importBundleSchema.parse(exported),
      adminImport,
    )
    expect(again).toMatchObject({ created: 0, skipped: 4 })
    expect(await target.kanso.calendar.list(range)).toHaveLength(3)
    expect(target.queries()).toBeLessThanOrEqual(10)
  })

  it('skips entries that are not valid, and repeated ones', async () => {
    const report = await target.kanso.transfer.import(
      bundleOf({
        calendar: [
          event,
          event,
          { kind: 'event', startDate: '2026-12-24', endDate: '2026-12-24' },
          { kind: 'party', startDate: '2026-12-24', endDate: '2026-12-24' },
          { ...closed, endDate: '2026-12-01' },
        ],
      }),
      adminImport,
    )
    expect(report.created).toBe(1)
    expect(report.skipped).toBe(4)
    expect(report.warnings).toHaveLength(3)
    expect(report.warnings[0]).toMatch(/^calendar\[2\]/)
  })

  it('splits a long list into requests the server accepts', () => {
    const many = Array.from({ length: 1200 }, (_, index) => ({
      ...event,
      title: `Event ${index}`,
    }))
    const parts = splitBundle(
      importBundleSchema.parse({ version: 1, exportedAt: 'x', calendar: [] }),
    )
    expect(parts).toHaveLength(1)
    const big = splitBundle({
      ...importBundleSchema.parse({ version: 1, exportedAt: 'x' }),
      calendar: importBundleSchema.shape.calendar.unwrap().element.array().parse(many),
    })
    expect(big.map((part) => part.calendar.length)).toEqual([500, 500, 200])
  })
})
