import { z } from 'zod'
import { isCalendarDate } from './dates.ts'
import { redirectUrlSchema } from './urls.ts'

export { isCalendarDate }

/**
 * Calendar (Phase 19). Dates and times are wall-clock strings in the site's
 * time zone (`2026-12-24`, `10:30`): a shop's day off is "the 24th, there",
 * and converting it to UTC would move it whenever the zone or its daylight
 * saving rules change. Strings in these formats also sort chronologically.
 */

export const calendarDateSchema = z.string().refine(isCalendarDate, 'Use a date as YYYY-MM-DD')
/** `HH:MM`, 00:00-23:59. */
export const calendarTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time as HH:MM')
/** `YYYY-MM`. */
export const calendarMonthSchema = z
  .string()
  .refine((value) => isCalendarDate(`${value}-01`), 'Use a month as YYYY-MM')

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
export type Weekday = (typeof WEEKDAYS)[number]

export const timeRangeSchema = z
  .object({ start: calendarTimeSchema, end: calendarTimeSchema })
  .refine((range) => range.start < range.end, {
    message: 'The end must be after the start',
    path: ['end'],
  })
export type TimeRange = z.infer<typeof timeRangeSchema>

export const CALENDAR_RANGES_PER_DAY = 3

/** Opening hours of one day; open with no ranges means "open, hours not given". */
export const dayHoursSchema = z
  .object({
    closed: z.boolean().default(false),
    ranges: z.array(timeRangeSchema).max(CALENDAR_RANGES_PER_DAY).default([]),
  })
  .refine(
    (day) =>
      day.ranges.every(
        (range, index) => index === 0 || (day.ranges[index - 1]?.end ?? '') <= range.start,
      ),
    { message: 'Ranges must be in order and must not overlap', path: ['ranges'] },
  )
export type DayHours = z.infer<typeof dayHoursSchema>

const openDay: DayHours = { closed: false, ranges: [] }

export const weeklyHoursSchema = z.object(
  Object.fromEntries(WEEKDAYS.map((day) => [day, dayHoursSchema.default(openDay)])) as Record<
    Weekday,
    z.ZodDefault<typeof dayHoursSchema>
  >,
)
export type WeeklyHours = z.infer<typeof weeklyHoursSchema>

/** The `calendar` row of the settings table. */
export const calendarSettingsSchema = z.object({
  /** Off by default: the admin menu and the public blocks show nothing until it is on. */
  enabled: z.boolean().default(false),
  weekStartsOn: z.enum(['sun', 'mon']).default('sun'),
  hours: weeklyHoursSchema.default(
    Object.fromEntries(WEEKDAYS.map((day) => [day, openDay])) as WeeklyHours,
  ),
})
export type CalendarSettings = z.infer<typeof calendarSettingsSchema>

/**
 * - `event`: something that happens (a class, a sale, a concert)
 * - `closed`: the place is closed that day (overrides the weekly hours)
 * - `hours`: open with other hours that day (overrides the weekly hours)
 */
export const CALENDAR_ENTRY_KINDS = ['event', 'closed', 'hours'] as const
export type CalendarEntryKind = (typeof CALENDAR_ENTRY_KINDS)[number]

/** Longest span of one entry, in days. */
export const CALENDAR_ENTRY_MAX_DAYS = 366

/** Days from `from` to `to` (0 for the same day). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export const calendarEntryInputSchema = z
  .object({
    kind: z.enum(CALENDAR_ENTRY_KINDS),
    title: z.string().trim().max(120).default(''),
    description: z.string().trim().max(2000).default(''),
    startDate: calendarDateSchema,
    endDate: calendarDateSchema,
    allDay: z.boolean().default(true),
    startTime: calendarTimeSchema.nullable().default(null),
    endTime: calendarTimeSchema.nullable().default(null),
    /** Where the entry links to on the public calendar: a path or an http(s) URL. */
    url: redirectUrlSchema.nullable().default(null),
    /** Unpublished entries are visible in the admin only. */
    published: z.boolean().default(true),
    /** Events only: the booking form that takes reservations for it (Phase 20). */
    bookingFormId: z.number().int().positive().nullable().default(null),
    /** Places for those reservations. */
    capacity: z.number().int().min(1).max(10_000).nullable().default(null),
  })
  .superRefine((entry, ctx) => {
    const span = daysBetween(entry.startDate, entry.endDate)
    if (span < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'The end must not be before the start',
      })
    } else if (span >= CALENDAR_ENTRY_MAX_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: `An entry spans at most ${CALENDAR_ENTRY_MAX_DAYS} days`,
      })
    }
    if (entry.kind === 'event' && entry.bookingFormId !== null && entry.capacity === null) {
      ctx.addIssue({ code: 'custom', path: ['capacity'], message: 'Give the number of places' })
    }
    if (entry.kind === 'event' && !entry.title) {
      ctx.addIssue({ code: 'custom', path: ['title'], message: 'An event needs a title' })
    }
    const timed = entry.kind === 'hours' || (entry.kind === 'event' && !entry.allDay)
    if (timed && !entry.startTime) {
      ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'Give a start time' })
    }
    if (entry.kind === 'hours' && !entry.endTime) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'Give an end time' })
    }
    if (
      timed &&
      entry.startTime &&
      entry.endTime &&
      (entry.kind === 'hours' || span === 0) &&
      entry.endTime <= entry.startTime
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'The end must be after the start',
      })
    }
  })
  .transform((entry) => {
    // Times only mean something for timed events and special hours.
    const timed = entry.kind === 'hours' || (entry.kind === 'event' && !entry.allDay)
    return {
      ...entry,
      allDay: entry.kind === 'event' ? entry.allDay : true,
      startTime: timed ? entry.startTime : null,
      endTime: timed ? entry.endTime : null,
      bookingFormId: entry.kind === 'event' ? entry.bookingFormId : null,
      capacity: entry.kind === 'event' && entry.bookingFormId !== null ? entry.capacity : null,
    }
  })
export type CalendarEntryInput = z.input<typeof calendarEntryInputSchema>
export type CalendarEntryValues = z.output<typeof calendarEntryInputSchema>

export type CalendarEntry = CalendarEntryValues & {
  id: number
  createdAt: string
  updatedAt: string
  /** Read from an external calendar (Phase 21): read-only, with a negative id. */
  imported?: boolean
}

// --- External calendar (iCal) import, Phase 21 T127 -------------------------

/**
 * Which imported events close the shop for the day (only all-day events can):
 * - `keyword`: all-day events whose title contains the keyword
 * - `allDay`: every all-day event
 * - `none`: none; everything is an event
 */
export const CALENDAR_FEED_RULES = ['keyword', 'allDay', 'none'] as const
export type CalendarFeedRule = (typeof CALENDAR_FEED_RULES)[number]

/**
 * An iCal address; `webcal://` (what calendar apps hand out) is read as
 * `https://`. Plain http is allowed only for this machine, for local
 * development and tests (a Worker on Cloudflare cannot reach it anyway).
 */
const feedUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .transform((value) => value.replace(/^webcal:\/\//i, 'https://'))
  .refine(
    (value) =>
      URL.canParse(value) &&
      (/^https:\/\/\S+$/i.test(value) ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(value)),
    { message: 'Use an https:// address' },
  )

/** The `calendarFeed` row of the settings table: administrators only, never exported. */
export const calendarFeedSettingsSchema = z
  .object({
    /** Null: no import (and the imported entries are removed). */
    url: feedUrlSchema.nullable().default(null),
    closedRule: z.enum(CALENDAR_FEED_RULES).default('keyword'),
    closedKeyword: z.string().trim().max(40).default('休'),
  })
  .superRefine((value, ctx) => {
    if (value.closedRule === 'keyword' && value.closedKeyword === '') {
      ctx.addIssue({ code: 'custom', path: ['closedKeyword'], message: 'Give a keyword' })
    }
  })
export type CalendarFeedSettings = z.infer<typeof calendarFeedSettingsSchema>

/** Something the import passed over, for the admin to see. */
export type CalendarFeedWarning = {
  /**
   * - `rule`: a repeating event whose rule is not understood (left out)
   * - `zone`: an unknown time zone (read as the site's)
   * - `private`: private events (left out, never published)
   * - `limit`: more events than are kept (the rest left out)
   */
  code: 'rule' | 'zone' | 'private' | 'limit'
  title?: string
  count?: number
}

/** The `calendarFeedState` row: the last import and what it found. Never exported. */
export type CalendarFeedState = {
  /** When the last attempt ran (ISO). */
  checkedAt: string | null
  /** When entries were last read successfully (ISO). */
  importedAt: string | null
  /** Why the last attempt failed; the entries of the last success stay. */
  error: { code: 'http' | 'network' | 'too_large' | 'not_ical'; status?: number } | null
  warnings: CalendarFeedWarning[]
  entries: CalendarEntry[]
}

export const EMPTY_FEED_STATE: CalendarFeedState = {
  checkedAt: null,
  importedAt: null,
  error: null,
  warnings: [],
  entries: [],
}

/** Longest period one request may ask for. */
export const CALENDAR_QUERY_MAX_DAYS = 400

export const calendarRangeQuerySchema = z
  .object({ from: calendarDateSchema, to: calendarDateSchema })
  .refine((range) => daysBetween(range.from, range.to) >= 0, {
    message: 'The end must not be before the start',
    path: ['to'],
  })
  .refine((range) => daysBetween(range.from, range.to) < CALENDAR_QUERY_MAX_DAYS, {
    message: `Ask for at most ${CALENDAR_QUERY_MAX_DAYS} days`,
    path: ['to'],
  })

// --- Dates as wall-clock strings -------------------------------------------

function parts(date: string): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))]
}

function format(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** `date` moved by `days` (negative goes back). */
export function addDays(date: string, days: number): string {
  const [year, month, day] = parts(date)
  const moved = new Date(Date.UTC(year, month - 1, day + days))
  return format(moved.getUTCFullYear(), moved.getUTCMonth() + 1, moved.getUTCDate())
}

/** `YYYY-MM` moved by `months`. */
export function addMonths(month: string, months: number): string {
  const [year, monthNumber] = parts(`${month}-01`)
  const moved = new Date(Date.UTC(year, monthNumber - 1 + months, 1))
  return format(moved.getUTCFullYear(), moved.getUTCMonth() + 1, 1).slice(0, 7)
}

export function weekdayOf(date: string): Weekday {
  const [year, month, day] = parts(date)
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? 'sun'
}

function wallClockParts(timeZone: string, now: Date, withTime: boolean): Record<string, string> {
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { ...options, timeZone })
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' })
  }
  return Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]))
}

/** Today in `timeZone` (an IANA name; an unknown one falls back to UTC). */
export function todayIn(timeZone: string, now = new Date()): string {
  const values = wallClockParts(timeZone, now, false)
  return `${values.year}-${values.month}-${values.day}`
}

/** The wall clock in `timeZone` as `YYYY-MM-DDTHH:MM` (an unknown zone falls back to UTC). */
export function nowIn(timeZone: string, now = new Date()): string {
  const values = wallClockParts(timeZone, now, true)
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

/** `YYYY-MM-DDTHH:MM` moved by `minutes`, as on a clock without daylight saving. */
export function addMinutes(dateTime: string, minutes: number): string {
  const moved = new Date(Date.parse(`${dateTime}:00Z`) + minutes * 60_000)
  return moved.toISOString().slice(0, 16)
}

/**
 * The weeks shown for `month` (`YYYY-MM`): whole weeks from the one holding the
 * 1st to the one holding the last day, starting on `weekStartsOn`.
 */
export function monthWeeks(month: string, weekStartsOn: 'sun' | 'mon'): string[][] {
  const first = `${month}-01`
  const offset = (WEEKDAYS.indexOf(weekdayOf(first)) - (weekStartsOn === 'mon' ? 1 : 0) + 7) % 7
  const last = addDays(`${addMonths(month, 1)}-01`, -1)
  const weeks: string[][] = []
  let day = addDays(first, -offset)
  while (day <= last) {
    const week: string[] = []
    for (let index = 0; index < 7; index++) {
      week.push(day)
      day = addDays(day, 1)
    }
    weeks.push(week)
  }
  return weeks
}

/** What a day looks like once the weekly hours and that day's entries are combined. */
export type CalendarDay = {
  date: string
  closed: boolean
  /** The title of the closing entry, when one closed the day. */
  closedReason: string | null
  /** Opening hours; empty when closed or when no hours are given. */
  hours: TimeRange[]
  /** The hours come from a special-hours entry instead of the weekly hours. */
  specialHours: boolean
  /** Events of the day, in time order (all-day events first). */
  events: CalendarEntry[]
}

/** Combines the weekly hours with the entries that cover `date`. */
export function calendarDay(
  date: string,
  settings: Pick<CalendarSettings, 'hours'>,
  entries: CalendarEntry[],
): CalendarDay {
  const covering = entries.filter((entry) => entry.startDate <= date && entry.endDate >= date)
  const closing = covering.find((entry) => entry.kind === 'closed')
  const special = covering.filter((entry) => entry.kind === 'hours')
  const weekly = settings.hours[weekdayOf(date)]
  const events = covering
    .filter((entry) => entry.kind === 'event')
    .sort(
      (a, b) =>
        Number(!a.allDay) - Number(!b.allDay) ||
        (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
        a.id - b.id,
    )
  if (closing) {
    return {
      date,
      closed: true,
      closedReason: closing.title || null,
      hours: [],
      specialHours: false,
      events,
    }
  }
  if (special.length > 0) {
    const hours = special
      .flatMap((entry) =>
        entry.startTime && entry.endTime ? [{ start: entry.startTime, end: entry.endTime }] : [],
      )
      .sort((a, b) => a.start.localeCompare(b.start))
    return { date, closed: false, closedReason: null, hours, specialHours: true, events }
  }
  return {
    date,
    closed: weekly.closed,
    closedReason: null,
    hours: weekly.closed ? [] : weekly.ranges,
    specialHours: false,
    events,
  }
}
