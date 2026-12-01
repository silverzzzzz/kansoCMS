import { type BookingChoice, type BookingSettings, minutesOf, timeOf } from './booking.ts'
import {
  addDays,
  addMinutes,
  type CalendarEntry,
  type CalendarSettings,
  calendarDay,
  type TimeRange,
  type WeeklyHours,
  weekdayOf,
} from './calendar.ts'

/**
 * What a booking form can still take (Phase 20 T120). Pure functions over
 * what the caller loaded: the weekly hours, the calendar entries (closed days,
 * special hours, events), the staff and the bookings that are not cancelled.
 * The same calculation lists the choices on the public page and checks the
 * one a visitor sends; the database still refuses an overbooking on its own
 * when two visitors send at once (T121).
 */

/** Longest period one availability request may cover. */
export const AVAILABILITY_MAX_DAYS = 62

/** A booking as far as availability is concerned. */
export type BookedTime = {
  formId: number
  staffId: number | null
  calendarEntryId: number | null
  startDate: string
  /** Inclusive. */
  endDate: string
  startTime: string | null
  endTime: string | null
  quantity: number
}

export type AvailabilityStaff = {
  id: number
  sortOrder: number
  active: boolean
  /** Null works the business hours. */
  hours: WeeklyHours | null
}

export type AvailableSlot = {
  /** `HH:MM`. */
  start: string
  end: string
  /** Places at this time: the capacity, or the staff working then. */
  total: number
  remaining: number
  /** Staff free at this time, in display order (forms with staff). */
  staffIds: number[]
}

export type AvailableEvent = {
  entryId: number
  title: string
  startTime: string | null
  endTime: string | null
  endDate: string
  total: number
  remaining: number
}

/**
 * Why a day takes no bookings at all:
 * - `closed`: the shop is closed
 * - `no-hours`: open, but no hours are set to make slots from
 * - `ended`: the day is past, or too close to book
 * - `beyond`: further ahead than bookings are taken
 * - `none`: nothing to book (no events that day, nobody working)
 */
export type UnavailableReason = 'closed' | 'no-hours' | 'ended' | 'beyond' | 'none'

export type AvailabilityDay = {
  date: string
  unavailable: UnavailableReason | null
  /** Places the day offers (summed over its slots or events); 0 when unavailable. */
  total: number
  remaining: number
  /** Slot mode: the start times still ahead, in order. */
  slots: AvailableSlot[]
  /** Event mode: the events starting that day that take bookings through this form. */
  events: AvailableEvent[]
}

export type AvailabilityInput = {
  formId: number
  settings: BookingSettings
  calendar: Pick<CalendarSettings, 'hours'>
  /** Published calendar entries touching `from`..`to`. */
  entries: CalendarEntry[]
  /** The staff the form offers, in any order; inactive ones are skipped. */
  staff: AvailabilityStaff[]
  /**
   * Bookings that are not cancelled: the form's own, those of the staff it
   * offers (from any form) and those of its events.
   */
  bookings: BookedTime[]
  from: string
  to: string
  /** The site's wall clock, `YYYY-MM-DDTHH:MM` (`nowIn`). */
  now: string
}

type Span = { start: number; end: number }
type Use = Span & { quantity: number }

const WHOLE_DAY: Span = { start: 0, end: 24 * 60 }

function spans(ranges: TimeRange[]): Span[] {
  return ranges.map((range) => ({ start: minutesOf(range.start), end: minutesOf(range.end) }))
}

function intersect(a: Span[], b: Span[]): Span[] {
  const result: Span[] = []
  for (const x of a) {
    for (const y of b) {
      const start = Math.max(x.start, y.start)
      const end = Math.min(x.end, y.end)
      if (start < end) result.push({ start, end })
    }
  }
  return result.sort((x, y) => x.start - y.start)
}

/** Where a booking sits on `date`, in minutes; one without times takes the whole day. */
function useOn(booking: BookedTime, date: string): Use | null {
  if (booking.startDate > date || booking.endDate < date) return null
  if (booking.startTime === null || booking.endTime === null) {
    return { ...WHOLE_DAY, quantity: booking.quantity }
  }
  return {
    start: minutesOf(booking.startTime),
    end: minutesOf(booking.endTime),
    quantity: booking.quantity,
  }
}

/** The most places in use at one moment of `span`. */
function peakUse(uses: Use[], span: Span): number {
  const overlapping = uses.filter((use) => use.start < span.end && span.start < use.end)
  const moments = [
    span.start,
    ...overlapping.map((use) => use.start).filter((start) => start > span.start),
  ]
  let peak = 0
  for (const moment of moments) {
    let inUse = 0
    for (const use of overlapping) {
      if (use.start <= moment && moment < use.end) inUse += use.quantity
    }
    peak = Math.max(peak, inUse)
  }
  return peak
}

function fits(span: Span, ranges: Span[]): boolean {
  return ranges.some((range) => range.start <= span.start && span.end <= range.end)
}

/** Start times from the beginning of each range, `interval` apart, that leave room for `duration`. */
function startsIn(ranges: Span[], duration: number, interval: number): number[] {
  const starts = new Set<number>()
  for (const range of ranges) {
    for (let start = range.start; start + duration <= range.end; start += interval) {
      starts.add(start)
    }
  }
  return [...starts].sort((a, b) => a - b)
}

function byDisplayOrder(a: AvailabilityStaff, b: AvailabilityStaff) {
  return a.sortOrder - b.sortOrder || a.id - b.id
}

/**
 * A staff member's hours on a day: the shop's hours, cut down to their own
 * hours for the weekday when they have them. When the shop is open without
 * hours, their own hours stand alone.
 */
function staffSpans(member: AvailabilityStaff, date: string, shop: Span[]): Span[] {
  const own = member.hours?.[weekdayOf(date)]
  if (own?.closed) return []
  if (!own || own.ranges.length === 0) return shop
  return shop.length > 0 ? intersect(shop, spans(own.ranges)) : spans(own.ranges)
}

function unavailable(date: string, reason: UnavailableReason): AvailabilityDay {
  return { date, unavailable: reason, total: 0, remaining: 0, slots: [], events: [] }
}

function summed(date: string, items: { total: number; remaining: number }[]) {
  return {
    date,
    unavailable: null,
    total: items.reduce((sum, item) => sum + item.total, 0),
    remaining: items.reduce((sum, item) => sum + item.remaining, 0),
  }
}

function slotDay(input: AvailabilityInput, date: string, earliest: string): AvailabilityDay {
  const { settings } = input
  const day = calendarDay(date, input.calendar, input.entries)
  if (day.closed) return unavailable(date, 'closed')
  const shop = spans(day.hours)
  const withStaff = settings.staffMode === 'choose'
  const team = withStaff
    ? input.staff
        .filter((member) => member.active && settings.staffIds.includes(member.id))
        .sort(byDisplayOrder)
        .map((member) => ({ id: member.id, hours: staffSpans(member, date, shop) }))
        .filter((member) => member.hours.length > 0)
    : []
  if (withStaff ? team.length === 0 : shop.length === 0) {
    return unavailable(date, shop.length === 0 ? 'no-hours' : 'none')
  }

  const duration = settings.durationMinutes
  const ranges = withStaff ? team.flatMap((member) => member.hours) : shop
  const starts = startsIn(ranges, duration, settings.intervalMinutes)
  if (starts.length === 0) return unavailable(date, 'none')
  const ahead = starts.filter((start) => `${date}T${timeOf(start)}` >= earliest)
  if (ahead.length === 0) return unavailable(date, 'ended')

  const usesOf = (filter: (booking: BookedTime) => boolean) =>
    input.bookings.filter(filter).flatMap((booking) => useOn(booking, date) ?? [])
  const formUses = withStaff ? [] : usesOf((booking) => booking.formId === input.formId)
  const staffUses = new Map(
    team.map((member) => [member.id, usesOf((booking) => booking.staffId === member.id)]),
  )

  const slots: AvailableSlot[] = ahead.map((start) => {
    const span = { start, end: start + duration }
    const times = { start: timeOf(span.start), end: timeOf(span.end) }
    if (!withStaff) {
      const remaining = Math.max(0, settings.capacity - peakUse(formUses, span))
      return { ...times, total: settings.capacity, remaining, staffIds: [] }
    }
    const atWork = team.filter((member) => fits(span, member.hours))
    const free = atWork.filter((member) => peakUse(staffUses.get(member.id) ?? [], span) === 0)
    return {
      ...times,
      total: atWork.length,
      remaining: free.length,
      staffIds: free.map((member) => member.id),
    }
  })
  return { ...summed(date, slots), slots, events: [] }
}

function dayStart(input: AvailabilityInput, date: string): string {
  const first = calendarDay(date, input.calendar, input.entries).hours[0]
  return `${date}T${first?.start ?? '00:00'}`
}

function wholeDay(input: AvailabilityInput, date: string, earliest: string): AvailabilityDay {
  const day = calendarDay(date, input.calendar, input.entries)
  if (day.closed) return unavailable(date, 'closed')
  if (dayStart(input, date) < earliest) return unavailable(date, 'ended')
  const used = input.bookings
    .filter((booking) => booking.formId === input.formId)
    .reduce((sum, booking) => sum + (useOn(booking, date)?.quantity ?? 0), 0)
  const total = input.settings.capacity
  return {
    ...summed(date, [{ total, remaining: Math.max(0, total - used) }]),
    slots: [],
    events: [],
  }
}

function eventDay(input: AvailabilityInput, date: string, earliest: string): AvailabilityDay {
  const offered = input.entries.filter(
    (entry) =>
      entry.kind === 'event' &&
      entry.startDate === date &&
      entry.bookingFormId === input.formId &&
      entry.capacity !== null,
  )
  if (offered.length === 0) return unavailable(date, 'none')
  const ahead = offered
    .filter((entry) => `${date}T${entry.startTime ?? '00:00'}` >= earliest)
    .sort(
      (a, b) =>
        Number(!a.allDay) - Number(!b.allDay) ||
        (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
        a.id - b.id,
    )
  if (ahead.length === 0) return unavailable(date, 'ended')
  const events: AvailableEvent[] = ahead.map((entry) => {
    const total = entry.capacity ?? 0
    const used = input.bookings
      .filter((booking) => booking.calendarEntryId === entry.id)
      .reduce((sum, booking) => sum + booking.quantity, 0)
    return {
      entryId: entry.id,
      title: entry.title,
      startTime: entry.startTime,
      endTime: entry.endTime,
      endDate: entry.endDate,
      total,
      remaining: Math.max(0, total - used),
    }
  })
  return { ...summed(date, events), slots: [], events }
}

/** The places left on each day from `input.from` to `input.to`. */
export function bookingAvailability(input: AvailabilityInput): AvailabilityDay[] {
  const today = input.now.slice(0, 10)
  const earliest = addMinutes(input.now, input.settings.leadHours * 60)
  const last = addDays(today, input.settings.horizonDays)
  const days: AvailabilityDay[] = []
  for (let date = input.from; date <= input.to; date = addDays(date, 1)) {
    if (date < today) days.push(unavailable(date, 'ended'))
    else if (date > last) days.push(unavailable(date, 'beyond'))
    else if (input.settings.mode === 'slot') days.push(slotDay(input, date, earliest))
    else if (input.settings.mode === 'day') days.push(wholeDay(input, date, earliest))
    else days.push(eventDay(input, date, earliest))
  }
  return days
}

/** The marks of a booking calendar; pages read the words out (`levels`) beside them. */
export const AVAILABILITY_MARKS = { open: '○', few: '△', full: '×', closed: '－' } as const

/**
 * How full a day looks at a glance (the ○△× of a booking calendar): `few`
 * once a quarter or less of its places are left.
 */
export function availabilityLevel(day: AvailabilityDay): 'open' | 'few' | 'full' | 'closed' {
  if (day.unavailable || day.total === 0) return 'closed'
  if (day.remaining === 0) return 'full'
  return day.remaining * 4 <= day.total ? 'few' : 'open'
}

/** The days a choice needs availability for: one, or a stay of `days` days. */
export function choiceRange(
  choice: Pick<BookingChoice, 'date' | 'days'>,
  settings: BookingSettings,
) {
  const length = settings.mode === 'day' ? Math.max(1, choice.days ?? 1) : 1
  return { from: choice.date, to: addDays(choice.date, length - 1) }
}

/** A booking ready to be stored. */
export type ResolvedBooking = {
  startDate: string
  endDate: string
  startTime: string | null
  endTime: string | null
  staffId: number | null
  calendarEntryId: number | null
  quantity: number
}

/**
 * - `invalid`: the choice is incomplete or does not fit the form
 * - `unavailable`: not bookable then (closed, ended, not a start time, staff not offered)
 * - `full`: bookable then, but not enough places left
 */
export type ChoiceProblem = 'invalid' | 'unavailable' | 'full'

export type ChoiceResult =
  | { ok: true; booking: ResolvedBooking }
  | { ok: false; problem: ChoiceProblem }

/**
 * Checks a visitor's choice against the availability of `choiceRange(choice)`
 * and settles it: with "no preference" the first free staff member in display
 * order takes the booking.
 */
export function resolveChoice(
  days: AvailabilityDay[],
  settings: BookingSettings,
  choice: BookingChoice,
): ChoiceResult {
  const fail = (problem: ChoiceProblem): ChoiceResult => ({ ok: false, problem })
  const quantity = choice.quantity
  if (quantity > settings.maxQuantity) return fail('invalid')
  const day = days.find((candidate) => candidate.date === choice.date)
  if (!day) return fail('invalid')

  if (settings.mode === 'slot') {
    if (!choice.time) return fail('invalid')
    if (day.unavailable) return fail('unavailable')
    const slot = day.slots.find((candidate) => candidate.start === choice.time)
    if (!slot) return fail('unavailable')
    const booking = {
      startDate: day.date,
      endDate: day.date,
      startTime: slot.start,
      endTime: slot.end,
      calendarEntryId: null,
      quantity,
    }
    if (settings.staffMode === 'none') {
      return slot.remaining >= quantity
        ? { ok: true, booking: { ...booking, staffId: null } }
        : fail('full')
    }
    const wanted = choice.staff === undefined || choice.staff === 'any' ? null : choice.staff
    if (wanted !== null && !settings.staffIds.includes(wanted)) return fail('unavailable')
    const staffId = wanted === null ? slot.staffIds[0] : slot.staffIds.find((id) => id === wanted)
    return staffId === undefined ? fail('full') : { ok: true, booking: { ...booking, staffId } }
  }

  if (settings.mode === 'day') {
    const length = choice.days ?? 1
    if (length > settings.maxDays) return fail('invalid')
    const endDate = addDays(choice.date, length - 1)
    const stay = days.filter(
      (candidate) => candidate.date >= choice.date && candidate.date <= endDate,
    )
    if (stay.length !== length) return fail('invalid')
    if (stay.some((candidate) => candidate.unavailable)) return fail('unavailable')
    if (stay.some((candidate) => candidate.remaining < quantity)) return fail('full')
    return {
      ok: true,
      booking: {
        startDate: choice.date,
        endDate,
        startTime: null,
        endTime: null,
        staffId: null,
        calendarEntryId: null,
        quantity,
      },
    }
  }

  if (choice.event === undefined) return fail('invalid')
  if (day.unavailable) return fail('unavailable')
  const event = day.events.find((candidate) => candidate.entryId === choice.event)
  if (!event) return fail('unavailable')
  if (event.remaining < quantity) return fail('full')
  return {
    ok: true,
    booking: {
      startDate: day.date,
      endDate: day.date,
      startTime: event.startTime,
      endTime: event.endTime,
      staffId: null,
      calendarEntryId: event.entryId,
      quantity,
    },
  }
}
