import { createKanso } from '@kanso/core'
import { createBackup } from './backups.ts'
import { refreshCalendarFeed } from './calendar-feed.ts'
import type { Bindings } from './env.ts'
import { checkForUpdates, updateSource } from './updates.ts'

/**
 * Every site runs its Cron Trigger at the same minute, so the update check
 * waits a random time first instead of all sites asking GitHub at once.
 */
export const UPDATE_CHECK_SPREAD_MS = 5 * 60_000

export type DailyOptions = {
  /** Waits before the update check; tests pass their own. */
  wait?: (ms: number) => Promise<void>
}

/**
 * Everything the daily Cron Trigger does, in order. A failure is logged and
 * does not stop the next job, so a failing backup never blocks the cleanup.
 * The update check comes last: it waits and depends on another host.
 */
export async function runDaily(
  env: Bindings,
  now = new Date(),
  options: DailyOptions = {},
): Promise<void> {
  const jobs: [string, () => Promise<unknown>][] = [
    ['housekeeping', () => runHousekeeping(env, now)],
    ['calendar-feed', () => runCalendarFeed(env, now)],
    ['backup', () => runBackup(env, now)],
    ['updates', () => runUpdateCheck(env, options)],
  ]
  for (const [job, run] of jobs) {
    try {
      await run()
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          job,
          message: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }
}

/**
 * Reads the external calendar again (calendar-feed.ts), when one is set, and
 * starts a new page-cache generation when its entries changed.
 */
export async function runCalendarFeed(env: Bindings, now = new Date()) {
  const kanso = createKanso({ db: env.DB, media: env.MEDIA })
  const before = JSON.stringify((await kanso.calendar.feedState()).entries)
  const state = await refreshCalendarFeed(kanso, now)
  if (JSON.stringify(state.entries) !== before) await kanso.cacheVersion.bump()
  return state
}

/** Writes today's backup to R2 and keeps the newest seven (backups.ts). */
export async function runBackup(env: Bindings, now = new Date()) {
  return createBackup(createKanso({ db: env.DB, media: env.MEDIA }), now)
}

/**
 * Reads the release list of `UPDATE_REPOSITORY` for the admin's update notice
 * (updates.ts). Does nothing, and waits for nothing, when checks are off.
 */
export async function runUpdateCheck(env: Bindings, options: DailyOptions = {}) {
  if (!updateSource(env)) return null
  const wait =
    options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  await wait(Math.floor(Math.random() * UPDATE_CHECK_SPREAD_MS))
  return checkForUpdates(createKanso({ db: env.DB, media: env.MEDIA }), env)
}

/**
 * The daily Cron Trigger (`triggers.crons` in wrangler.jsonc): empties trash
 * older than the retention period and removes expired links, sessions and
 * old pageview rows. Purged content leaves one line in the activity log.
 */
export async function runHousekeeping(env: Bindings, now = new Date()) {
  const kanso = createKanso({ db: env.DB, media: env.MEDIA })
  const report = await kanso.housekeeping.run(now)
  if (report.pages + report.posts > 0) {
    await kanso.activity.log({
      actor: 'system',
      action: 'purge',
      targetType: 'trash',
      summary: `ゴミ箱を自動で整理 (固定ページ ${report.pages} 件・投稿 ${report.posts} 件を完全削除)`,
    })
  }
  return report
}
