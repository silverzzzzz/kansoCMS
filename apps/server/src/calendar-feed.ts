import { feedEntries, type Kanso, parseIcal } from '@kanso/core'
import {
  addDays,
  type CalendarFeedState,
  calendarFeedSettingsSchema,
  EMPTY_FEED_STATE,
  SETTINGS_KEYS,
  todayIn,
} from '@kanso/shared'

/**
 * Importing an external calendar (Phase 21 T127): reads the iCal address in
 * 設定 → カレンダー, turns its events into calendar entries and stores them in
 * one settings row, replacing the previous import at once. Runs daily and
 * when an administrator asks. A failed read keeps the entries of the last
 * good one and records why.
 */

/** Larger calendars are refused rather than read (a Worker's memory and time are short). */
export const FEED_MAX_BYTES = 2_000_000
/** Entries kept from one calendar. */
export const FEED_MAX_ENTRIES = 1000
export const FEED_TIMEOUT_MS = 15_000
/** Days kept before today (the calendar's previous month) and after it. */
export const FEED_DAYS_BACK = 31
export const FEED_DAYS_AHEAD = 366

/** The body as text, or null when it is longer than `limit` bytes. */
async function readLimited(response: Response, limit: number): Promise<string | null> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

export async function refreshCalendarFeed(
  kanso: Kanso,
  now = new Date(),
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Promise<CalendarFeedState> {
  const [config, previous, site] = await Promise.all([
    kanso.settings.get(SETTINGS_KEYS.calendarFeed, calendarFeedSettingsSchema),
    kanso.calendar.feedState(),
    kanso.settings.site(),
  ])
  if (!config.url) {
    // Switched off: what was imported goes too.
    if (previous.checkedAt !== null || previous.entries.length > 0) {
      await kanso.calendar.saveFeed(EMPTY_FEED_STATE)
    }
    return EMPTY_FEED_STATE
  }

  const checkedAt = now.toISOString()
  const failed = async (error: NonNullable<CalendarFeedState['error']>) => {
    const state = { ...previous, checkedAt, error }
    await kanso.calendar.saveFeed(state)
    return state
  }
  let body: string | null
  try {
    const response = await fetcher(config.url, {
      headers: { accept: 'text/calendar, */*;q=0.1' },
      redirect: 'follow',
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
    if (!response.ok) return failed({ code: 'http', status: response.status })
    if (Number(response.headers.get('content-length') ?? 0) > FEED_MAX_BYTES) {
      return failed({ code: 'too_large' })
    }
    body = await readLimited(response, FEED_MAX_BYTES)
  } catch {
    return failed({ code: 'network' })
  }
  if (body === null) return failed({ code: 'too_large' })
  if (!body.includes('BEGIN:VCALENDAR')) return failed({ code: 'not_ical' })

  const today = todayIn(site.timezone, now)
  const { entries, warnings } = feedEntries(parseIcal(body), {
    siteZone: site.timezone,
    from: addDays(today, -FEED_DAYS_BACK),
    to: addDays(today, FEED_DAYS_AHEAD),
    rule: config.closedRule,
    keyword: config.closedKeyword,
    max: FEED_MAX_ENTRIES,
  })
  const state: CalendarFeedState = {
    checkedAt,
    importedAt: checkedAt,
    error: null,
    warnings,
    entries,
  }
  await kanso.calendar.saveFeed(state)
  return state
}

/** What the admin's settings screen shows: the settings and the last import, without the entries. */
export async function calendarFeedView(kanso: Kanso) {
  const [settings, state] = await Promise.all([
    kanso.settings.get(SETTINGS_KEYS.calendarFeed, calendarFeedSettingsSchema),
    kanso.calendar.feedState(),
  ])
  const { entries, ...status } = state
  return { settings, status: { ...status, count: entries.length } }
}
