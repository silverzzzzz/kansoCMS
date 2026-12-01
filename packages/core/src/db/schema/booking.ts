import { BOOKING_STATUSES, type WeeklyHours } from '@kanso/shared'
import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { timestamps } from './_columns.ts'
import { calendarEntries } from './calendar.ts'
import { formSubmissions, forms } from './forms.ts'

/** People a slot booking can be made with (Phase 20 T125). */
export const staff = sqliteTable(
  'staff',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** Unique, so an export can refer to a staff member by name. */
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    /** Working hours per weekday; null works the business hours. */
    hoursJson: text('hours_json', { mode: 'json' }).$type<WeeklyHours | null>(),
    ...timestamps,
  },
  (t) => [uniqueIndex('staff_name_unique').on(t.name)],
)

/**
 * One booking (Phase 20). The visitor's answers are the linked form
 * submission; this row holds when, with whom and its state. Dates and times
 * are wall-clock text in the site's time zone; `end_date` is inclusive.
 * Only a hash of the cancel link's token is kept.
 */
export const bookings = sqliteTable(
  'bookings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    formId: integer('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    submissionId: integer('submission_id').references(() => formSubmissions.id, {
      onDelete: 'set null',
    }),
    staffId: integer('staff_id').references(() => staff.id, { onDelete: 'set null' }),
    calendarEntryId: integer('calendar_entry_id').references(() => calendarEntries.id, {
      onDelete: 'set null',
    }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    startTime: text('start_time'),
    endTime: text('end_time'),
    quantity: integer('quantity').notNull().default(1),
    status: text('status', { enum: BOOKING_STATUSES }).notNull().default('confirmed'),
    code: text('code').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp' }),
  },
  (t) => [
    uniqueIndex('bookings_code_unique').on(t.code),
    uniqueIndex('bookings_token_unique').on(t.tokenHash),
    index('bookings_form_dates_idx').on(t.formId, t.startDate, t.endDate),
    index('bookings_staff_date_idx').on(t.staffId, t.startDate),
  ],
)
