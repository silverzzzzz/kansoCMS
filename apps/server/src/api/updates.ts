import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { requireRole } from '../middleware/auth.ts'
import { CHECK_INTERVAL_MS, checkForUpdates, readUpdateState, updateView } from '../updates.ts'

/**
 * The update notice (updates.ts). Administrator sessions only: the running
 * version tells which fixes a site lacks, so neither editors nor API keys
 * read it.
 */
export const updates = new Hono<AppEnv>()
  .use('*', requireRole('admin'))
  .get('/', async (c) => c.json(updateView(await readUpdateState(c.var.kanso), c.env)))
  /** Checks now. Within a minute of the last check it answers with the stored result. */
  .post('/check', async (c) => {
    const state = await readUpdateState(c.var.kanso)
    const recent =
      state.attemptedAt !== null && Date.now() - Date.parse(state.attemptedAt) < CHECK_INTERVAL_MS
    const next = recent ? state : ((await checkForUpdates(c.var.kanso, c.env)) ?? state)
    return c.json(updateView(next, c.env))
  })
