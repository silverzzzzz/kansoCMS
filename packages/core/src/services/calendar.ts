import {
  type CalendarEntry,
  type CalendarEntryValues,
  type CalendarFeedState,
  calendarSettingsSchema,
  EMPTY_FEED_STATE,
  SETTINGS_KEYS,
} from '@kanso/shared'
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { calendarEntries, forms, settings } from '../db/schema/index.ts'
import { KansoError } from '../errors.ts'
import { takesEventBookings } from './forms.ts'

type Row = typeof calendarEntries.$inferSelect

function toEntry(row: Row): CalendarEntry {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    allDay: row.allDay,
    startTime: row.startTime,
    endTime: row.endTime,
    url: row.url,
    published: row.published,
    bookingFormId: row.bookingFormId,
    capacity: row.capacity,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Calendar entries and the calendar settings (Phase 19). Values arrive already
 * checked by `calendarEntryInputSchema`; dates are wall-clock text, so a range
 * query is a plain text comparison on the index.
 */
export function calendarService(db: Db) {
  async function get(id: number): Promise<CalendarEntry> {
    const row = await db.query.calendarEntries.findFirst({ where: eq(calendarEntries.id, id) })
    if (!row) throw KansoError.notFound('Calendar entry')
    return toEntry(row)
  }

  /** The last import from an external calendar, as stored (written only by `saveFeed`). */
  async function feedState(): Promise<CalendarFeedState> {
    const row = await db.query.settings.findFirst({
      where: eq(settings.key, SETTINGS_KEYS.calendarFeedState),
    })
    return (row?.valueJson as CalendarFeedState | undefined) ?? EMPTY_FEED_STATE
  }

  /** An event may take bookings only through a booking form for events. */
  async function checkBookingForm(values: CalendarEntryValues) {
    if (values.bookingFormId === null) return
    const form = await db.query.forms.findFirst({
      columns: { kind: true, bookingJson: true },
      where: eq(forms.id, values.bookingFormId),
    })
    if (!form || !takesEventBookings(form)) {
      throw KansoError.validation('Invalid calendar entry', [
        { path: 'bookingFormId', message: 'Choose a booking form for events' },
      ])
    }
  }

  return {
    async settings() {
      const row = await db.query.settings.findFirst({
        where: eq(settings.key, SETTINGS_KEYS.calendar),
      })
      return calendarSettingsSchema.parse(row?.valueJson ?? {})
    },

    /**
     * Entries that touch `from`..`to` (inclusive), in date order, with those
     * imported from an external calendar (Phase 21) unless `imported: false`.
     * Two queries, run together.
     */
    async list(
      range: { from: string; to: string },
      options: { publishedOnly?: boolean; imported?: boolean } = {},
    ) {
      const [rows, feed] = await Promise.all([
        db
          .select()
          .from(calendarEntries)
          .where(
            and(
              lte(calendarEntries.startDate, range.to),
              gte(calendarEntries.endDate, range.from),
              options.publishedOnly ? eq(calendarEntries.published, true) : undefined,
            ),
          )
          .orderBy(
            asc(calendarEntries.startDate),
            // All-day entries before timed ones on the same day.
            sql`${calendarEntries.startTime} is not null`,
            asc(calendarEntries.startTime),
            asc(calendarEntries.id),
          ),
        options.imported === false ? Promise.resolve(null) : feedState(),
      ])
      const entries = rows.map(toEntry)
      const imported = (feed?.entries ?? []).filter(
        (entry) => entry.startDate <= range.to && entry.endDate >= range.from,
      )
      if (imported.length === 0) return entries
      return [...entries, ...imported].sort(
        (a, b) =>
          a.startDate.localeCompare(b.startDate) ||
          Number(a.startTime !== null) - Number(b.startTime !== null) ||
          (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
          a.id - b.id,
      )
    },

    feedState,

    /** Stores the result of an import; the entries replace the previous ones at once. */
    async saveFeed(state: CalendarFeedState) {
      await db
        .insert(settings)
        .values({ key: SETTINGS_KEYS.calendarFeedState, valueJson: state })
        .onConflictDoUpdate({ target: settings.key, set: { valueJson: state } })
    },

    get,

    async create(values: CalendarEntryValues): Promise<CalendarEntry> {
      await checkBookingForm(values)
      const [row] = await db.insert(calendarEntries).values(values).returning()
      if (!row) throw new Error('Calendar insert did not return a row')
      return toEntry(row)
    },

    async update(id: number, values: CalendarEntryValues): Promise<CalendarEntry> {
      await checkBookingForm(values)
      const [row] = await db
        .update(calendarEntries)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(calendarEntries.id, id))
        .returning()
      if (!row) throw KansoError.notFound('Calendar entry')
      return toEntry(row)
    },

    /** Removes the entry; returns it as it was, for the activity log. */
    async delete(id: number): Promise<CalendarEntry> {
      const [row] = await db.delete(calendarEntries).where(eq(calendarEntries.id, id)).returning()
      if (!row) throw KansoError.notFound('Calendar entry')
      return toEntry(row)
    },
  }
}

export type CalendarService = ReturnType<typeof calendarService>
