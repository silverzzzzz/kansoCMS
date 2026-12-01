import { zValidator } from '@hono/zod-validator'
import {
  type CalendarEntry,
  calendarEntryInputSchema,
  calendarRangeQuerySchema,
} from '@kanso/shared'
import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { logActivity } from './activity.ts'
import { idParamSchema, validationHook } from './validate.ts'

const KIND_LABELS = { event: '予定', closed: '休業日', hours: '特別な営業時間' } as const

/** `予定「クリスマス会」(12/24)` for the activity log. */
function describe(entry: CalendarEntry): string {
  const date = entry.startDate.slice(5).replace('-', '/').replace(/^0/, '')
  const name = entry.title ? `「${entry.title}」` : ''
  return `${KIND_LABELS[entry.kind]}${name}(${date})`
}

/**
 * Calendar entries (Phase 19). Reading needs a session or a read key, like the
 * rest of the API; writing needs write access. The settings (switch, weekly
 * hours) are read here by every signed-in person, because the admin's menu and
 * calendar need them, and saved under /settings/calendar by administrators.
 */
export const calendar = new Hono<AppEnv>()
  .get('/', async (c) => c.json({ settings: await c.var.kanso.calendar.settings() }))
  .get('/entries', zValidator('query', calendarRangeQuerySchema, validationHook), async (c) => {
    return c.json({ items: await c.var.kanso.calendar.list(c.req.valid('query')) })
  })
  .post('/entries', zValidator('json', calendarEntryInputSchema, validationHook), async (c) => {
    const item = await c.var.kanso.calendar.create(c.req.valid('json'))
    await logActivity(c, {
      action: 'create',
      targetType: 'calendar_entry',
      targetId: item.id,
      summary: `${describe(item)}を作成`,
    })
    return c.json({ item }, 201)
  })
  .get('/entries/:id', zValidator('param', idParamSchema, validationHook), async (c) => {
    return c.json({ item: await c.var.kanso.calendar.get(c.req.valid('param').id) })
  })
  .put(
    '/entries/:id',
    zValidator('param', idParamSchema, validationHook),
    zValidator('json', calendarEntryInputSchema, validationHook),
    async (c) => {
      const item = await c.var.kanso.calendar.update(c.req.valid('param').id, c.req.valid('json'))
      await logActivity(c, {
        action: 'update',
        targetType: 'calendar_entry',
        targetId: item.id,
        summary: `${describe(item)}を更新`,
      })
      return c.json({ item })
    },
  )
  .delete('/entries/:id', zValidator('param', idParamSchema, validationHook), async (c) => {
    const item = await c.var.kanso.calendar.delete(c.req.valid('param').id)
    await logActivity(c, {
      action: 'delete',
      targetType: 'calendar_entry',
      targetId: item.id,
      summary: `${describe(item)}を削除`,
    })
    return c.json({ ok: true })
  })
