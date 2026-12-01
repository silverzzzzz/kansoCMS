import { zValidator } from '@hono/zod-validator'
import { staffInputSchema } from '@kanso/shared'
import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { logActivity } from './activity.ts'
import { idParamSchema, validationHook } from './validate.ts'

/**
 * Staff members for slot bookings (Phase 20 T125). Like calendar entries:
 * reading needs a session or a read key, changing needs write access.
 */
export const staff = new Hono<AppEnv>()
  .get('/', async (c) => c.json({ items: await c.var.kanso.staff.list() }))
  .post('/', zValidator('json', staffInputSchema, validationHook), async (c) => {
    const item = await c.var.kanso.staff.create(c.req.valid('json'))
    await logActivity(c, {
      action: 'create',
      targetType: 'staff',
      targetId: item.id,
      summary: `担当者「${item.name}」を追加`,
    })
    return c.json({ item }, 201)
  })
  .get('/:id', zValidator('param', idParamSchema, validationHook), async (c) => {
    return c.json({ item: await c.var.kanso.staff.get(c.req.valid('param').id) })
  })
  .put(
    '/:id',
    zValidator('param', idParamSchema, validationHook),
    zValidator('json', staffInputSchema, validationHook),
    async (c) => {
      const item = await c.var.kanso.staff.update(c.req.valid('param').id, c.req.valid('json'))
      await logActivity(c, {
        action: 'update',
        targetType: 'staff',
        targetId: item.id,
        summary: `担当者「${item.name}」を更新`,
      })
      return c.json({ item })
    },
  )
  .delete('/:id', zValidator('param', idParamSchema, validationHook), async (c) => {
    const item = await c.var.kanso.staff.delete(c.req.valid('param').id)
    await logActivity(c, {
      action: 'delete',
      targetType: 'staff',
      targetId: item.id,
      summary: `担当者「${item.name}」を削除`,
    })
    return c.json({ ok: true })
  })
