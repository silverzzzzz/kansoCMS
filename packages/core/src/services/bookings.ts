import {
  AVAILABILITY_MAX_DAYS,
  type AvailabilityDay,
  addDays,
  BOOKING_CODE_ALPHABET,
  BOOKING_CODE_LENGTH,
  type BookedTime,
  type Booking,
  type BookingSettings,
  bookingAvailability,
  bookingSettingsSchema,
  canCancel,
  daysBetween,
  nowIn,
  type ResolvedBooking,
  type SubmissionMeta,
  type SubmissionValues,
} from '@kanso/shared'
import { and, asc, eq, gte, inArray, lte, ne, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { bookings, calendarEntries, formSubmissions, forms, staff } from '../db/schema/index.ts'
import { isUniqueViolation, KansoError } from '../errors.ts'
import { calendarService } from './calendar.ts'

/** A booking form as stored (`forms` row); only its id and settings matter here. */
export type BookingFormRef = { id: number; kind: string; bookingJson: BookingSettings | null }

/** A staff member as a visitor sees them. */
export type OfferedStaff = { id: number; name: string; description: string }

export type FormAvailability = {
  /** Bookings come with the calendar: while it is off, nothing is taken. */
  calendarEnabled: boolean
  weekStartsOn: 'sun' | 'mon'
  settings: BookingSettings
  /** The active staff the form offers, in display order (slot forms with staff). */
  staff: OfferedStaff[]
  days: AvailabilityDay[]
}

/** A booking with what the visitor's page shows about it. */
export type BookingDetails = {
  booking: Booking
  form: { id: number; slug: string; name: string; successMessage: string }
  settings: BookingSettings
  staffName: string | null
  eventTitle: string | null
}

type Row = typeof bookings.$inferSelect

function toBooking(row: Row): Booking {
  return {
    id: row.id,
    formId: row.formId,
    submissionId: row.submissionId,
    staffId: row.staffId,
    calendarEntryId: row.calendarEntryId,
    startDate: row.startDate,
    endDate: row.endDate,
    startTime: row.startTime,
    endTime: row.endTime,
    quantity: row.quantity,
    status: row.status,
    code: row.code,
    createdAt: row.createdAt.toISOString(),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
  }
}

function settingsOf(form: BookingFormRef): BookingSettings {
  if (form.kind !== 'booking' || !form.bookingJson) throw KansoError.notFound('Booking form')
  // Stored settings may predate fields added since; parsing fills their defaults.
  return bookingSettingsSchema.parse(form.bookingJson)
}

/** A booking number: easy to read out, unique by the index (a clash is retried). */
function bookingCode(): string {
  const size = BOOKING_CODE_ALPHABET.length
  // Bytes at or above the largest multiple of `size` would favour the first letters.
  const limit = 256 - (256 % size)
  let code = ''
  while (code.length < BOOKING_CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(BOOKING_CODE_LENGTH * 2))) {
      if (byte < limit && code.length < BOOKING_CODE_LENGTH)
        code += BOOKING_CODE_ALPHABET[byte % size]
    }
  }
  return code
}

/** The secret of a cancel link: 256 random bits, base64url. */
function cancelToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

async function tokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The condition under which a new booking still fits, checked inside the
 * statement that inserts it. D1 runs one statement at a time, so two
 * visitors sending at once cannot both take the last place.
 */
function stillFits(formId: number, settings: BookingSettings, booking: ResolvedBooking): SQL {
  const live = sql`status <> 'cancelled'`
  const quantity = booking.quantity
  if (settings.mode === 'event') {
    return sql`${quantity} + (
      select coalesce(sum(quantity), 0) from bookings
      where calendar_entry_id = ${booking.calendarEntryId} and ${live}
    ) <= (
      select capacity from calendar_entries
      where id = ${booking.calendarEntryId} and booking_form_id = ${formId} and published = 1
    )`
  }
  if (settings.mode === 'day') {
    const dates: SQL[] = []
    for (let date = booking.startDate; date <= booking.endDate; date = addDays(date, 1)) {
      dates.push(sql`select ${date} as day`)
    }
    return sql`not exists (
      select 1 from (${sql.join(dates, sql` union all `)}) as stay
      where ${quantity} + (
        select coalesce(sum(quantity), 0) from bookings
        where form_id = ${formId} and ${live}
          and start_date <= stay.day and end_date >= stay.day
      ) > ${settings.capacity}
    )`
  }
  const date = booking.startDate
  const sameDay = sql`start_date <= ${date} and end_date >= ${date}`
  // A booking without times (left from a day booking) takes the whole day.
  if (booking.staffId !== null) {
    return sql`not exists (
      select 1 from bookings
      where staff_id = ${booking.staffId} and ${live} and ${sameDay}
        and coalesce(start_time, '00:00') < ${booking.endTime}
        and ${booking.startTime} < coalesce(end_time, '24:00')
    )`
  }
  // The busiest moment of the slot is its start or the start of a booking inside it.
  return sql`not exists (
    select 1 from (
      select ${booking.startTime} as moment
      union
      select start_time from bookings
      where form_id = ${formId} and ${live} and ${sameDay}
        and start_time > ${booking.startTime} and start_time < ${booking.endTime}
    ) as moments
    where ${quantity} + (
      select coalesce(sum(quantity), 0) from bookings
      where form_id = ${formId} and ${live} and ${sameDay}
        and coalesce(start_time, '00:00') <= moments.moment
        and moments.moment < coalesce(end_time, '24:00')
    ) > ${settings.capacity}
  )`
}

/**
 * Bookings (Phase 20). `availability` loads what the pure calculation in
 * `@kanso/shared` needs, in four queries run together; `create` stores a
 * choice that calculation settled, refusing it in the same statement when
 * the places have gone meanwhile.
 */
export function bookingsService(db: Db) {
  const calendar = calendarService(db)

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

  /** Inserts the booking if it still fits; null when it does not. */
  async function insertIfFits(
    form: BookingFormRef,
    settings: BookingSettings,
    booking: ResolvedBooking,
    hash: string,
  ): Promise<number | null> {
    const status = settings.approval === 'auto' ? 'confirmed' : 'pending'
    for (let attempt = 0; ; attempt++) {
      try {
        const rows = await db.all<{ id: number }>(sql`
          insert into bookings (
            form_id, staff_id, calendar_entry_id, start_date, end_date,
            start_time, end_time, quantity, status, code, token_hash
          )
          select ${form.id}, ${booking.staffId}, ${booking.calendarEntryId}, ${booking.startDate},
            ${booking.endDate}, ${booking.startTime}, ${booking.endTime}, ${booking.quantity},
            ${status}, ${bookingCode()}, ${hash}
          where ${stillFits(form.id, settings, booking)}
          returning id`)
        return rows[0]?.id ?? null
      } catch (error) {
        // A clash of booking numbers (one in 10^11 or so): draw another.
        if (attempt < 2 && isUniqueViolation(error)) continue
        throw error
      }
    }
  }

  async function findByHash(hash: string): Promise<BookingDetails | null> {
    const [row] = await db
      .select({
        booking: bookings,
        formId: forms.id,
        formSlug: forms.slug,
        formName: forms.name,
        successMessage: forms.successMessage,
        bookingJson: forms.bookingJson,
        staffName: staff.name,
        eventTitle: calendarEntries.title,
      })
      .from(bookings)
      .innerJoin(forms, eq(forms.id, bookings.formId))
      .leftJoin(staff, eq(staff.id, bookings.staffId))
      .leftJoin(calendarEntries, eq(calendarEntries.id, bookings.calendarEntryId))
      .where(eq(bookings.tokenHash, hash))
      .limit(1)
    if (!row) return null
    return {
      booking: toBooking(row.booking),
      form: {
        id: row.formId,
        slug: row.formSlug,
        name: row.formName,
        successMessage: row.successMessage,
      },
      // A form switched back to a contact form keeps the defaults for its old bookings.
      settings: bookingSettingsSchema.parse(row.bookingJson ?? {}),
      staffName: row.staffName,
      eventTitle: row.eventTitle,
    }
  }

  /** The booking a cancel link points at, or null. */
  async function findByToken(token: string): Promise<BookingDetails | null> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null
    return findByHash(await tokenHash(token))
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
        weekStartsOn: calendarSettings.weekStartsOn,
        settings,
        staff: members
          .filter((member) => member.active)
          .map(({ id, name, description }) => ({ id, name, description })),
        days,
      }
    },

    /**
     * Stores a booking `resolveChoice` settled, with the visitor's answers as a
     * form submission. Throws a conflict when the places went in the meantime.
     * Returns the cancel link's token, which is not kept (only its hash).
     */
    async create(
      form: BookingFormRef,
      booking: ResolvedBooking,
      answers: { values: SubmissionValues; meta: SubmissionMeta },
    ): Promise<{ booking: Booking; token: string; submissionId: number }> {
      const settings = settingsOf(form)
      const token = cancelToken()
      const id = await insertIfFits(form, settings, booking, await tokenHash(token))
      if (id === null) throw KansoError.conflict('No places left')
      try {
        const [submission] = await db
          .insert(formSubmissions)
          .values({ formId: form.id, dataJson: answers.values, metaJson: answers.meta })
          .returning({ id: formSubmissions.id })
        if (!submission) throw new Error('Form submission insert did not return a row')
        const [row] = await db
          .update(bookings)
          .set({ submissionId: submission.id })
          .where(eq(bookings.id, id))
          .returning()
        if (!row) throw new Error('Booking update did not return a row')
        return { booking: toBooking(row), token, submissionId: submission.id }
      } catch (error) {
        // Without the answers the booking is no use to anyone: give the place back.
        await db.delete(bookings).where(eq(bookings.id, id))
        throw error
      }
    },

    findByToken,

    /**
     * Cancels through the cancel link, until the form's deadline (`now` is
     * the site's clock, `YYYY-MM-DDTHH:MM`).
     */
    async cancelByToken(token: string, now: string): Promise<BookingDetails> {
      const details = await findByToken(token)
      if (!details) throw KansoError.notFound('Booking')
      if (!canCancel(details.booking, details.settings, now)) {
        throw KansoError.conflict('The booking can no longer be cancelled')
      }
      const [row] = await db
        .update(bookings)
        .set({ status: 'cancelled', cancelledAt: new Date() })
        .where(and(eq(bookings.id, details.booking.id), ne(bookings.status, 'cancelled')))
        .returning()
      return row ? { ...details, booking: toBooking(row) } : details
    },
  }
}

export type BookingsService = ReturnType<typeof bookingsService>
