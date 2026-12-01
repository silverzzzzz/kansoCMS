import { zValidator } from '@hono/zod-validator'
import { buildBookingsCsv } from '@kanso/core'
import { bookingListQuerySchema, bookingStatusUpdateSchema } from '@kanso/shared'
import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { logActivity } from './activity.ts'
import { idParamSchema, validationHook } from './validate.ts'

/**
 * Bookings in the admin (Phase 20 T122). Like form submissions, they hold the
 * visitors' answers: reading needs a session or a read key, confirming and
 * cancelling need write access. Nothing here takes a booking; that happens
 * on the public page only.
 */
export const bookings = new Hono<AppEnv>()
  .get('/', zValidator('query', bookingListQuerySchema, validationHook), async (c) => {
    return c.json(await c.var.kanso.bookings.list(c.req.valid('query')))
  })
  .get('/export.csv', zValidator('query', bookingListQuerySchema, validationHook), async (c) => {
    const query = c.req.valid('query')
    const [rows, form] = await Promise.all([
      c.var.kanso.bookings.listForExport(query),
      query.formId === undefined ? null : c.var.kanso.forms.get(query.formId),
    ])
    const name = `bookings-${form ? `${form.slug}-` : ''}${query.from}-${query.to}.csv`
    return c.body(buildBookingsCsv(rows, form?.fieldsJson ?? null), 200, {
      'cache-control': 'no-store',
      'content-disposition': `attachment; filename="${name}"`,
      'content-type': 'text/csv; charset=utf-8',
    })
  })
  .get('/:id', zValidator('param', idParamSchema, validationHook), async (c) => {
    return c.json({ item: await c.var.kanso.bookings.get(c.req.valid('param').id) })
  })
  .patch(
    '/:id',
    zValidator('param', idParamSchema, validationHook),
    zValidator('json', bookingStatusUpdateSchema, validationHook),
    async (c) => {
      const { status } = c.req.valid('json')
      const item = await c.var.kanso.bookings.setStatus(c.req.valid('param').id, status)
      await logActivity(c, {
        action: 'update',
        targetType: 'booking',
        targetId: item.id,
        summary: `予約 ${item.code} を${status === 'confirmed' ? '確定' : '取り消し'}`,
      })
      return c.json({ item })
    },
  )
