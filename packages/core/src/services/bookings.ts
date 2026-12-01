import {
  AVAILABILITY_MAX_DAYS,
  type AvailabilityDay,
  type BookedTime,
  type BookingSettings,
  bookingAvailability,
  bookingSettingsSchema,
  daysBetween,
  nowIn,
} from '@kanso/shared'
import { and, asc, eq, gte, inArray, lte, ne, type SQL } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { bookings, calendarEntries, staff } from '../db/schema/index.ts'
import { KansoError } from '../errors.ts'
import { calendarService } from './calendar.ts'

/** A booking form as stored (`forms` row); only its id and settings matter here. */
export type BookingFormRef = { id: number; kind: string; bookingJson: BookingSettings | null }

/** A staff member as a visitor sees them. */
export type OfferedStaff = { id: number; name: string; description: string }

export type FormAvailability = {
  /** Bookings come with the calendar: while it is off, nothing is taken. */
  calendarEnabled: boolean
  settings: BookingSettings
  /** The active staff the form offers, in display order (slot forms with staff). */
  staff: OfferedStaff[]
  days: AvailabilityDay[]
}

/**
 * Bookings (Phase 20). `availability` loads what the pure calculation in
 * `@kanso/shared` needs, in four queries run together.
 */
export function bookingsService(db: Db) {
  const calendar = calendarService(db)

  function settingsOf(form: BookingFormRef): BookingSettings {
    if (form.kind !== 'booking' || !form.bookingJson) throw KansoError.notFound('Booking form')
    // Stored settings may predate fields added since; parsing fills their defaults.
    return bookingSettingsSchema.parse(form.bookingJson)
  }

  /** Bookings that are not cancelled and can take places from this form. */
  function bookedTimes(
    form: BookingFormRef,
    settings: BookingSettings,
    range: { from: string; to: string },
  ) {
    const live = ne(bookings.status, 'cancelled')
    const touching = and(lte(bookings.startDate, range.to), gte(bookings.endDate, range.from))
    let which: SQL | undefined
    if (settings.mode === 'event') {
      // Seats of the form's events, whichever form took them.
      which = inArray(
        bookings.calendarEntryId,
        db
          .select({ id: calendarEntries.id })
          .from(calendarEntries)
          .where(
            and(
              eq(calendarEntries.bookingFormId, form.id),
              gte(calendarEntries.startDate, range.from),
              lte(calendarEntries.startDate, range.to),
            ),
          ),
      )
    } else if (settings.mode === 'slot' && settings.staffMode === 'choose') {
      // A staff member is busy whichever form booked them.
      which = and(inArray(bookings.staffId, settings.staffIds), touching)
    } else {
      which = and(eq(bookings.formId, form.id), touching)
    }
    return db
      .select({
        formId: bookings.formId,
        staffId: bookings.staffId,
        calendarEntryId: bookings.calendarEntryId,
        startDate: bookings.startDate,
        endDate: bookings.endDate,
        startTime: bookings.startTime,
        endTime: bookings.endTime,
        quantity: bookings.quantity,
      })
      .from(bookings)
      .where(and(live, which)) satisfies Promise<BookedTime[]>
  }

  function offeredStaff(settings: BookingSettings) {
    if (settings.mode !== 'slot' || settings.staffMode !== 'choose') return Promise.resolve([])
    return db
      .select({
        id: staff.id,
        name: staff.name,
        description: staff.description,
        sortOrder: staff.sortOrder,
        active: staff.active,
        hours: staff.hoursJson,
      })
      .from(staff)
      .where(inArray(staff.id, settings.staffIds))
      .orderBy(asc(staff.sortOrder), asc(staff.id))
  }

  return {
    /**
     * The places left on each day of `range` (at most `AVAILABILITY_MAX_DAYS`
     * days) for a booking form, as of `now` on the site's clock.
     */
    async availability(
      form: BookingFormRef,
      range: { from: string; to: string },
      options: { timeZone: string; now?: Date },
    ): Promise<FormAvailability> {
      const settings = settingsOf(form)
      const span = daysBetween(range.from, range.to)
      if (!(span >= 0 && span < AVAILABILITY_MAX_DAYS)) {
        throw KansoError.validation(`Ask for 1 to ${AVAILABILITY_MAX_DAYS} days`)
      }
      const [calendarSettings, entries, members, booked] = await Promise.all([
        calendar.settings(),
        calendar.list(range, { publishedOnly: true }),
        offeredStaff(settings),
        bookedTimes(form, settings, range),
      ])
      const days = bookingAvailability({
        formId: form.id,
        settings,
        calendar: calendarSettings,
        entries,
        staff: members.map((member) => ({ ...member, hours: member.hours ?? null })),
        bookings: booked,
        from: range.from,
        to: range.to,
        now: nowIn(options.timeZone, options.now),
      })
      return {
        calendarEnabled: calendarSettings.enabled,
        settings,
        staff: members
          .filter((member) => member.active)
          .map(({ id, name, description }) => ({ id, name, description })),
        days,
      }
    },
  }
}

export type BookingsService = ReturnType<typeof bookingsService>
