import { CALENDAR_ENTRY_KINDS } from '@kanso/shared'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { timestamps } from './_columns.ts'

/**
 * Calendar entries (Phase 19): events, closed days and special opening hours.
 * Dates (`YYYY-MM-DD`) and times (`HH:MM`) are wall-clock text in the site's
 * time zone, which also sorts and compares correctly as text. `end_date` is
 * inclusive, so an entry covers `date` when start_date <= date <= end_date.
 */
export const calendarEntries = sqliteTable(
  'calendar_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind', { enum: CALENDAR_ENTRY_KINDS }).notNull(),
    title: text('title').notNull().default(''),
    description: text('description').notNull().default(''),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(true),
    startTime: text('start_time'),
    endTime: text('end_time'),
    url: text('url'),
    published: integer('published', { mode: 'boolean' }).notNull().default(true),
    /** An event that takes bookings through this form (Phase 20), with this many places. */
    bookingFormId: integer('booking_form_id'),
    capacity: integer('capacity'),
    ...timestamps,
  },
  (t) => [index('calendar_entries_dates_idx').on(t.startDate, t.endDate)],
)
