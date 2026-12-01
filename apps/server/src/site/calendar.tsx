import {
  AVAILABILITY_MARKS,
  addDays,
  addMonths,
  availabilityLevel,
  type CalendarDay,
  type CalendarEntry,
  type CalendarSettings,
  calendarDay,
  calendarMonthSchema,
  monthWeeks,
  type TimeRange,
  todayIn,
  WEEKDAYS,
  type Weekday,
} from '@kanso/shared'
import type { Context } from 'hono'
import type { AppEnv } from '../env.ts'
import type { SiteMessages } from '../i18n.ts'
import type { SiteRequestContext } from './context.ts'
import { BOOKING_PARAM, CALENDAR_PARAM } from './query-params.ts'

/**
 * The calendar block of the body (Phase 19). The renderer leaves
 * `<div data-kanso-calendar="month|list"></div>`; serving the page replaces it
 * with HTML built from the calendar entries. No JavaScript: the month table
 * moves with `?calendar=YYYY-MM` links, which the page cache keys separately.
 * A month table may name a booking form (`data-kanso-booking`, Phase 20 T124):
 * each day then carries ○△×－ for that form's places, and the page is never
 * cached so the marks stay current.
 */
const PLACEHOLDER =
  /<div data-kanso-calendar="(month|list)"(?: data-kanso-booking="([a-z0-9-]+)")?><\/div>/g
/** How far the month table moves from today; crawlers following "next" stop there. */
export const MONTHS_BACK = 12
export const MONTHS_AHEAD = 24
/** The list view shows this many days from today, at most `LIST_MAX` entries. */
export const LIST_DAYS = 90
const LIST_MAX = 30

type Messages = SiteMessages['calendar']

type Level = ReturnType<typeof availabilityLevel>

/** A month table's booking marks: each day's level, and where a free day leads. */
type BookingMarks = {
  levels: Map<string, Level>
  /** The booking form's date step, when that form is on this page too. */
  link: ((date: string) => string) | null
  words: SiteMessages['booking']['levels']
}

function AvailabilityMark({ date, marks }: { date: string; marks: BookingMarks }) {
  const level = marks.levels.get(date) ?? 'closed'
  const content = (
    <>
      <span aria-hidden="true">{AVAILABILITY_MARKS[level]}</span>
      <span class="visually-hidden">{marks.words[level]}</span>
    </>
  )
  const bookable = level === 'open' || level === 'few'
  return (
    <span class={`kanso-calendar__availability is-${level}`}>
      {bookable && marks.link ? (
        <a class="kanso-calendar__availability-link" href={marks.link(date)} rel="nofollow">
          {content}
        </a>
      ) : (
        content
      )}
    </span>
  )
}

export type Formatters = {
  month: (month: string) => string
  weekdayShort: (weekday: Weekday) => string
  weekdayLong: (weekday: Weekday) => string
  day: (date: string) => string
}

function utc(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

/** A Sunday, so that WEEKDAYS[i] falls on 2026-11-29 + i. */
const SUNDAY = '2026-11-29'

export function formatters(locale: string): Formatters {
  const safe = (options: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
    } catch {
      return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' })
    }
  }
  const month = safe({ year: 'numeric', month: 'long' })
  const short = safe({ weekday: 'short' })
  const long = safe({ weekday: 'long' })
  const day = safe({ month: 'short', day: 'numeric', weekday: 'short' })
  const weekdayDate = (weekday: Weekday) => utc(addDays(SUNDAY, WEEKDAYS.indexOf(weekday)))
  return {
    month: (value) => month.format(utc(`${value}-01`)),
    weekdayShort: (weekday) => short.format(weekdayDate(weekday)),
    weekdayLong: (weekday) => long.format(weekdayDate(weekday)),
    day: (date) => day.format(utc(date)),
  }
}

function ranges(hours: TimeRange[]): string {
  return hours.map((range) => `${range.start}–${range.end}`).join(', ')
}

function timeOf(entry: CalendarEntry, messages: Messages): string | null {
  if (entry.kind === 'closed') return null
  if (entry.kind === 'event' && entry.allDay) return messages.allDay
  if (!entry.startTime) return null
  return entry.endTime ? `${entry.startTime}–${entry.endTime}` : entry.startTime
}

function datesOf(entry: CalendarEntry, f: Formatters): string {
  return entry.startDate === entry.endDate
    ? f.day(entry.startDate)
    : `${f.day(entry.startDate)} – ${f.day(entry.endDate)}`
}

function EntryTitle({ entry, fallback }: { entry: CalendarEntry; fallback: string }) {
  const title = entry.title || fallback
  return entry.url ? <a href={entry.url}>{title}</a> : title
}

/** One entry in a list: dates, time, title (linked when it has a link), description. */
function EntryItem({
  entry,
  messages,
  f,
}: {
  entry: CalendarEntry
  messages: Messages
  f: Formatters
}) {
  const time = timeOf(entry, messages)
  const label =
    entry.kind === 'closed' ? messages.closed : entry.kind === 'hours' ? messages.specialHours : ''
  return (
    <li class={`kanso-calendar__entry kanso-calendar__entry--${entry.kind}`}>
      <p class="kanso-calendar__when">
        <span>{datesOf(entry, f)}</span>
        {time && <span>{time}</span>}
      </p>
      <p class="kanso-calendar__what">
        {label && <span class="kanso-calendar__label">{label}</span>}
        <EntryTitle entry={entry} fallback={label} />
      </p>
      {entry.description && <p class="kanso-calendar__description">{entry.description}</p>}
    </li>
  )
}

function Cell({
  day,
  inMonth,
  isToday,
  messages,
  marks,
}: {
  day: CalendarDay
  inMonth: boolean
  isToday: boolean
  messages: Messages
  marks: BookingMarks | undefined
}) {
  const classes = [
    'kanso-calendar__day',
    inMonth ? '' : 'is-outside',
    day.closed ? 'is-closed' : '',
    isToday ? 'is-today' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <td class={classes} aria-current={isToday ? 'date' : undefined}>
      <span class="kanso-calendar__date">{Number(day.date.slice(8, 10))}</span>
      {inMonth && marks && <AvailabilityMark date={day.date} marks={marks} />}
      {inMonth && day.closed && (
        <span class="kanso-calendar__status">
          {day.closedReason ? `${messages.closed} (${day.closedReason})` : messages.closed}
        </span>
      )}
      {inMonth && !day.closed && day.hours.length > 0 && (
        <span class="kanso-calendar__hours">
          {day.specialHours ? `${messages.specialHours} ` : ''}
          {ranges(day.hours)}
        </span>
      )}
      {inMonth && day.events.length > 0 && (
        // Narrow screens show this mark instead of the titles; the list below names the events.
        <span class="kanso-calendar__mark" aria-hidden="true" />
      )}
      {inMonth && day.events.length > 0 && (
        <ul class="kanso-calendar__events">
          {day.events.map((event) => (
            <li>
              {event.startTime && !event.allDay ? `${event.startTime} ` : ''}
              <EntryTitle entry={event} fallback="" />
            </li>
          ))}
        </ul>
      )}
    </td>
  )
}

function MonthView({
  id,
  month,
  today,
  settings,
  entries,
  messages,
  f,
  path,
  marks,
}: {
  id: string
  month: string
  today: string
  settings: CalendarSettings
  entries: CalendarEntry[]
  messages: Messages
  f: Formatters
  path: string
  marks?: BookingMarks
}) {
  const weeks = monthWeeks(month, settings.weekStartsOn)
  const order = settings.weekStartsOn === 'mon' ? [...WEEKDAYS.slice(1), 'sun' as const] : WEEKDAYS
  const thisMonth = today.slice(0, 7)
  const previous = addMonths(month, -1)
  const next = addMonths(month, 1)
  const link = (target: string) =>
    `${path}${target === thisMonth ? '' : `?${CALENDAR_PARAM}=${target}`}#${id}`
  const monthEntries = entries.filter(
    (entry) => entry.startDate <= `${month}-31` && entry.endDate >= `${month}-01`,
  )
  return (
    <section class="kanso-calendar kanso-calendar--month" id={id} aria-labelledby={`${id}-title`}>
      <div class="kanso-calendar__header">
        {previous >= addMonths(thisMonth, -MONTHS_BACK) ? (
          <a class="kanso-calendar__nav" href={link(previous)} rel="nofollow">
            ← {messages.previous}
          </a>
        ) : (
          <span />
        )}
        <h2 class="kanso-calendar__title" id={`${id}-title`}>
          {f.month(month)}
        </h2>
        {next <= addMonths(thisMonth, MONTHS_AHEAD) ? (
          <a class="kanso-calendar__nav" href={link(next)} rel="nofollow">
            {messages.next} →
          </a>
        ) : (
          <span />
        )}
      </div>
      <table class="kanso-calendar__table">
        <thead>
          <tr>
            {order.map((weekday) => (
              <th scope="col" abbr={f.weekdayLong(weekday)} class={`is-${weekday}`}>
                {f.weekdayShort(weekday)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr>
              {week.map((date) => (
                <Cell
                  day={calendarDay(date, settings, entries)}
                  inMonth={date.startsWith(month)}
                  isToday={date === today}
                  messages={messages}
                  marks={marks}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {marks && (
        <p class="kanso-calendar__legend">
          {(['open', 'few', 'full', 'closed'] as const).map((level) => (
            <span>
              {AVAILABILITY_MARKS[level]} {marks.words[level]}
            </span>
          ))}
        </p>
      )}
      <h3 class="kanso-calendar__subtitle">{messages.monthList}</h3>
      {monthEntries.length > 0 ? (
        <ul class="kanso-calendar__list">
          {monthEntries.map((entry) => (
            <EntryItem entry={entry} messages={messages} f={f} />
          ))}
        </ul>
      ) : (
        <p class="kanso-calendar__empty">{messages.noEntries}</p>
      )}
    </section>
  )
}

function ListView({
  id,
  entries,
  messages,
  f,
}: {
  id: string
  entries: CalendarEntry[]
  messages: Messages
  f: Formatters
}) {
  return (
    <section class="kanso-calendar kanso-calendar--list" id={id} aria-labelledby={`${id}-title`}>
      <h2 class="kanso-calendar__title" id={`${id}-title`}>
        {messages.upcoming}
      </h2>
      {entries.length > 0 ? (
        <ul class="kanso-calendar__list">
          {entries.slice(0, LIST_MAX).map((entry) => (
            <EntryItem entry={entry} messages={messages} f={f} />
          ))}
        </ul>
      ) : (
        <p class="kanso-calendar__empty">{messages.noEntries}</p>
      )}
    </section>
  )
}

/** The month asked for with `?calendar=`, kept within the months the table may show. */
export function requestedMonth(value: string | undefined, today: string): string {
  const thisMonth = today.slice(0, 7)
  if (!value || !calendarMonthSchema.safeParse(value).success) return thisMonth
  if (value < addMonths(thisMonth, -MONTHS_BACK) || value > addMonths(thisMonth, MONTHS_AHEAD)) {
    return thisMonth
  }
  return value
}

export function hasCalendar(html: string): boolean {
  return html.includes('<div data-kanso-calendar=')
}

/**
 * The ○△×－ of the booking forms that month tables name, for the days shown.
 * A name that is not a booking form (any more) shows no marks. Each form is
 * one lookup and one availability read (four queries).
 */
async function bookingMarks(
  c: Context<AppEnv>,
  html: string,
  slugs: string[],
  range: { from: string; to: string },
  ctx: Pick<SiteRequestContext, 'messages' | 'timeZone'>,
  now: Date,
): Promise<Map<string, BookingMarks>> {
  const marks = new Map<string, BookingMarks>()
  const unique = [...new Set(slugs)]
  if (unique.length === 0) return marks
  // The places change with every booking.
  c.header('cache-control', 'no-store')
  await Promise.all(
    unique.map(async (slug) => {
      const form = await c.var.kanso.forms.findBySlug(slug)
      if (form?.kind !== 'booking') return
      const availability = await c.var.kanso.bookings.availability(form, range, {
        timeZone: ctx.timeZone,
        now,
      })
      const onPage = html.includes(`<div data-kanso-form="${slug}"></div>`)
      marks.set(slug, {
        levels: new Map(availability.days.map((day) => [day.date, availabilityLevel(day)])),
        link: onPage
          ? (date) => `${c.req.path}?${BOOKING_PARAM}=${slug}&date=${date}#kanso-booking-${slug}`
          : null,
        words: ctx.messages.booking.levels,
      })
    }),
  )
  return marks
}

/**
 * Replaces the calendar placeholders in `html`. With the calendar switched off
 * they disappear. One settings read and at most two range queries, whatever
 * the number of calendars on the page.
 */
export async function prepareCalendars(
  c: Context<AppEnv>,
  html: string,
  ctx: Pick<SiteRequestContext, 'locale' | 'messages' | 'timeZone'>,
  now = new Date(),
): Promise<string> {
  if (!hasCalendar(html)) return html
  const today = todayIn(ctx.timeZone, now)
  const settings = await c.var.kanso.calendar.settings()
  if (!settings.enabled) return html.replace(PLACEHOLDER, '')

  const placeholders = [...html.matchAll(PLACEHOLDER)].map((match) => ({
    view: match[1],
    booking: match[2],
  }))
  const views = placeholders.map((placeholder) => placeholder.view)
  const month = requestedMonth(c.req.query(CALENDAR_PARAM), today)
  const weeks = monthWeeks(month, settings.weekStartsOn)
  const [monthEntries, listEntries] = await Promise.all([
    views.includes('month')
      ? c.var.kanso.calendar.list(
          { from: weeks[0]?.[0] ?? `${month}-01`, to: weeks.at(-1)?.at(-1) ?? `${month}-28` },
          { publishedOnly: true },
        )
      : [],
    views.includes('list')
      ? c.var.kanso.calendar.list(
          { from: today, to: addDays(today, LIST_DAYS) },
          { publishedOnly: true },
        )
      : [],
  ])
  const marks = await bookingMarks(
    c,
    html,
    placeholders.flatMap((placeholder) =>
      placeholder.view === 'month' && placeholder.booking ? [placeholder.booking] : [],
    ),
    { from: weeks[0]?.[0] ?? `${month}-01`, to: weeks.at(-1)?.at(-1) ?? `${month}-28` },
    ctx,
    now,
  )
  const f = formatters(ctx.locale)
  const messages = ctx.messages.calendar
  let index = 0
  return html.replace(PLACEHOLDER, (_placeholder, view: string, booking?: string) => {
    index += 1
    const id = `kanso-calendar-${index}`
    return view === 'list'
      ? String(<ListView id={id} entries={listEntries} messages={messages} f={f} />)
      : String(
          <MonthView
            id={id}
            month={month}
            today={today}
            settings={settings}
            entries={monthEntries}
            messages={messages}
            f={f}
            path={c.req.path}
            marks={booking ? marks.get(booking) : undefined}
          />,
        )
  })
}
