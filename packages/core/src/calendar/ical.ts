import {
  addDays,
  addMinutes,
  CALENDAR_ENTRY_MAX_DAYS,
  type CalendarEntry,
  type CalendarFeedRule,
  type CalendarFeedWarning,
  daysBetween,
  nowIn,
  redirectUrlSchema,
  WEEKDAYS,
  type Weekday,
  weekdayOf,
} from '@kanso/shared'

/**
 * Reading an iCal (RFC 5545) calendar such as Google Calendar's address
 * (Phase 21 T127): its events, repeating ones expanded, as calendar entries
 * on the site's clock. Only what a shop's calendar uses is understood:
 * all-day and timed events, time zones by IANA name, DAILY/WEEKLY/MONTHLY/
 * YEARLY rules with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY and BYMONTH,
 * EXDATE, and moved or cancelled instances (RECURRENCE-ID). Anything else is
 * left out with a warning rather than guessed.
 */

type Property = { name: string; params: Record<string, string>; value: string }
export type IcalEvent = Property[]

/** The events of an iCal text (components inside an event, such as alarms, are skipped). */
export function parseIcal(text: string): IcalEvent[] {
  const lines = text.replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g, '').split(/\r\n|\n|\r/)
  const events: IcalEvent[] = []
  let current: IcalEvent | null = null
  let nested = 0
  for (const line of lines) {
    const property = parseLine(line)
    if (!property) continue
    if (property.name === 'BEGIN') {
      if (current) nested += 1
      else if (property.value.toUpperCase() === 'VEVENT') current = []
    } else if (property.name === 'END') {
      if (nested > 0) nested -= 1
      else if (current && property.value.toUpperCase() === 'VEVENT') {
        events.push(current)
        current = null
      }
    } else if (current && nested === 0) {
      current.push(property)
    }
  }
  return events
}

function parseLine(line: string): Property | null {
  let quoted = false
  let colon = -1
  const cuts: number[] = []
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (char === '"') quoted = !quoted
    else if (!quoted && char === ';') cuts.push(index)
    else if (!quoted && char === ':') {
      colon = index
      break
    }
  }
  if (colon <= 0) return null
  const head = line.slice(0, colon)
  const parts: string[] = []
  let start = 0
  for (const cut of cuts) {
    parts.push(head.slice(start, cut))
    start = cut + 1
  }
  parts.push(head.slice(start))
  const params: Record<string, string> = {}
  for (const part of parts.slice(1)) {
    const equals = part.indexOf('=')
    if (equals > 0) {
      params[part.slice(0, equals).toUpperCase()] = part.slice(equals + 1).replace(/^"|"$/g, '')
    }
  }
  return { name: (parts[0] ?? '').toUpperCase(), params, value: line.slice(colon + 1) }
}

function text(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) =>
    char === 'n' || char === 'N' ? '\n' : char,
  )
}

function first(event: IcalEvent, name: string): Property | undefined {
  return event.find((property) => property.name === name)
}

// --- Times -------------------------------------------------------------------

/** A moment as written: a date, maybe a time, and the zone the wall clock is in. */
type Moment = {
  date: string
  /** `HH:MM`; null for a whole day. */
  time: string | null
  /** `utc`, `floating` (the site's clock) or an IANA zone. */
  zone: string
}

function parseMoment(value: string, params: Record<string, string>): Moment | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim())
  if (!match) return null
  const date = `${match[1]}-${match[2]}-${match[3]}`
  if (params.VALUE === 'DATE' || match[4] === undefined)
    return { date, time: null, zone: 'floating' }
  const zone = match[7] ? 'utc' : (params.TZID ?? 'floating')
  return { date, time: `${match[4]}:${match[5]}`, zone }
}

function knownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The instant a wall clock in `zone` shows `wall` (`YYYY-MM-DDTHH:MM`). */
function instantOf(wall: string, zone: string): number {
  const guess = Date.parse(`${wall}:00Z`)
  if (zone === 'utc') return guess
  const offset = (at: number) => Date.parse(`${nowIn(zone, new Date(at))}:00Z`) - at
  const first = guess - offset(guess)
  const second = guess - offset(first)
  return second
}

type Clock = {
  /** The site's zone; floating times and dates are read on it. */
  siteZone: string
  warn: (warning: CalendarFeedWarning) => void
}

/** `wall` in `zone` as the site's wall clock. */
function onSiteClock(wall: string, zone: string, clock: Clock): string {
  if (zone === 'floating' || zone === clock.siteZone) return wall
  return nowIn(clock.siteZone, new Date(instantOf(wall, zone)))
}

/** The zone a moment's wall clock is in, known or not (unknown ones read as the site's). */
function zoneOf(moment: Moment, clock: Clock, title: string): string {
  if (moment.zone === 'utc' || moment.zone === 'floating') return moment.zone
  if (knownZone(moment.zone)) return moment.zone
  clock.warn({ code: 'zone', title })
  return 'floating'
}

function durationMinutes(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  )
  if (!match) return null
  const [weeks, days, hours, minutes] = [2, 3, 4, 5].map((index) => Number(match[index] ?? 0))
  const total = (weeks ?? 0) * 7 * 1440 + (days ?? 0) * 1440 + (hours ?? 0) * 60 + (minutes ?? 0)
  return match[1] === '-' ? -total : total
}

// --- Repeating events ----------------------------------------------------------

type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'
  interval: number
  count: number | null
  until: Moment | null
  byDay: { n: number | null; day: Weekday }[]
  byMonthDay: number[]
  byMonth: number[]
}

const DAY_CODES: Record<string, Weekday> = {
  SU: 'sun',
  MO: 'mon',
  TU: 'tue',
  WE: 'wed',
  TH: 'thu',
  FR: 'fri',
  SA: 'sat',
}
const UNDERSTOOD = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'WKST',
])

/** The rule, or null when it asks for something not understood. */
function parseRule(value: string): Rule | null {
  const parts = Object.fromEntries(
    value.split(';').map((part) => {
      const [key = '', val = ''] = part.split('=')
      return [key.toUpperCase(), val]
    }),
  )
  if (Object.keys(parts).some((key) => key !== '' && !UNDERSTOOD.has(key))) return null
  const freq = parts.FREQ
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null
  const numbers = (list: string | undefined) =>
    (list ? list.split(',') : []).map(Number).filter((n) => Number.isInteger(n) && n !== 0)
  const byDay: Rule['byDay'] = []
  for (const item of parts.BYDAY ? parts.BYDAY.split(',') : []) {
    const match = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item.trim().toUpperCase())
    const day = match ? DAY_CODES[match[2] ?? ''] : undefined
    if (!match || !day) return null
    byDay.push({ n: match[1] ? Number(match[1]) : null, day })
  }
  const interval = Number(parts.INTERVAL ?? 1)
  const count = parts.COUNT === undefined ? null : Number(parts.COUNT)
  if (!Number.isInteger(interval) || interval < 1) return null
  if (count !== null && (!Number.isInteger(count) || count < 1)) return null
  const byMonthDay = numbers(parts.BYMONTHDAY)
  const byMonth = numbers(parts.BYMONTH)
  if (byMonthDay.some((n) => n < -31 || n > 31) || byMonth.some((n) => n < 1 || n > 12)) {
    return null
  }
  const until = parts.UNTIL ? parseMoment(parts.UNTIL, {}) : null
  if (parts.UNTIL && !until) return null
  return { freq, interval, count, until, byDay, byMonthDay, byMonth }
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function format(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The days of a month a monthly or yearly rule picks, in order. */
function monthDays(year: number, month: number, rule: Rule, startDay: number): string[] {
  const last = daysInMonth(year, month)
  const all = Array.from({ length: last }, (_, index) => format(year, month, index + 1))
  let days = all
  if (rule.byMonthDay.length > 0) {
    const picked = new Set(rule.byMonthDay.map((n) => (n > 0 ? n : last + n + 1)))
    days = days.filter((date) => picked.has(Number(date.slice(8, 10))))
  }
  if (rule.byDay.length > 0) {
    days = days.filter((date) => {
      const weekday = weekdayOf(date)
      const same = all.filter((other) => weekdayOf(other) === weekday)
      const position = same.indexOf(date)
      return rule.byDay.some(
        (pick) =>
          pick.day === weekday &&
          (pick.n === null ||
            (pick.n > 0 ? position === pick.n - 1 : position === same.length + pick.n)),
      )
    })
  }
  if (rule.byMonthDay.length === 0 && rule.byDay.length === 0) {
    days = startDay <= last ? [format(year, month, startDay)] : []
  }
  return days
}

/**
 * The rule's dates from `start`, in order, up to `last`. Every loop stops at
 * `last` on its own, so a rule that never matches cannot run forever.
 */
function* ruleDates(start: string, rule: Rule, last: string): Generator<string> {
  const startYear = Number(start.slice(0, 4))
  const startMonth = Number(start.slice(5, 7))
  const startDay = Number(start.slice(8, 10))
  if (rule.freq === 'DAILY') {
    for (let date = start; date <= last; date = addDays(date, rule.interval)) {
      const month = Number(date.slice(5, 7))
      if (rule.byMonth.length > 0 && !rule.byMonth.includes(month)) continue
      if (rule.byDay.length > 0 && !rule.byDay.some((pick) => pick.day === weekdayOf(date)))
        continue
      yield date
    }
  }
  if (rule.freq === 'WEEKLY') {
    const days = rule.byDay.length > 0 ? rule.byDay.map((pick) => pick.day) : [weekdayOf(start)]
    // Weeks start on Monday (WKST is rarely anything else for a shop's calendar).
    const offset = (WEEKDAYS.indexOf(weekdayOf(start)) + 6) % 7
    for (
      let week = addDays(start, -offset);
      week <= last;
      week = addDays(week, 7 * rule.interval)
    ) {
      for (let index = 0; index < 7; index++) {
        const date = addDays(week, index)
        if (date >= start && date <= last && days.includes(weekdayOf(date))) yield date
      }
    }
  }
  if (rule.freq === 'MONTHLY') {
    for (let step = 0; ; step += rule.interval) {
      const total = startMonth - 1 + step
      const year = startYear + Math.floor(total / 12)
      const month = (total % 12) + 1
      if (format(year, month, 1) > last) return
      if (rule.byMonth.length > 0 && !rule.byMonth.includes(month)) continue
      for (const date of monthDays(year, month, rule, startDay)) {
        if (date >= start && date <= last) yield date
      }
    }
  }
  if (rule.freq === 'YEARLY') {
    const months = rule.byMonth.length > 0 ? [...rule.byMonth].sort((a, b) => a - b) : [startMonth]
    for (let year = startYear; format(year, 1, 1) <= last; year += rule.interval) {
      for (const month of months) {
        for (const date of monthDays(year, month, rule, startDay)) {
          if (date >= start && date <= last) yield date
        }
      }
    }
  }
}

// --- Events to entries ------------------------------------------------------------

export type FeedOptions = {
  siteZone: string
  /** The site's days to keep entries for (inclusive). */
  from: string
  to: string
  rule: CalendarFeedRule
  keyword: string
  /** At most this many entries are kept. */
  max: number
}

/** One instance of an event on the event's own clock. */
type Instance = { date: string; time: string | null }

function instanceKey(moment: Moment, clock: Clock, eventZone: string): string {
  if (moment.time === null) return moment.date
  const zone = moment.zone === 'utc' || knownZone(moment.zone) ? moment.zone : 'floating'
  const wall = `${moment.date}T${moment.time}`
  if (zone === eventZone || zone === 'floating') return wall
  return nowIn(
    eventZone === 'floating' ? clock.siteZone : eventZone,
    new Date(instantOf(wall, zone)),
  )
}

/**
 * The entries of the events between `options.from` and `options.to` on the
 * site's clock, in time order, with negative ids, and what was left out.
 */
export function feedEntries(
  events: IcalEvent[],
  options: FeedOptions,
): { entries: CalendarEntry[]; warnings: CalendarFeedWarning[] } {
  const warnings: CalendarFeedWarning[] = []
  const warned = new Set<string>()
  const clock: Clock = {
    siteZone: options.siteZone,
    warn: (warning) => {
      const key = `${warning.code}:${warning.title ?? ''}`
      if (warned.has(key) || warnings.length >= 20) return
      warned.add(key)
      warnings.push(warning)
    },
  }
  // Moved or cancelled instances of repeating events, by UID: they replace the generated ones.
  const replaced = new Map<string, Set<string>>()
  for (const event of events) {
    const uid = first(event, 'UID')?.value
    const recurrence = first(event, 'RECURRENCE-ID')
    if (!uid || !recurrence) continue
    const moment = parseMoment(recurrence.value, recurrence.params)
    if (!moment) continue
    const start = first(event, 'DTSTART')
    const startMoment = start ? parseMoment(start.value, start.params) : null
    const zone =
      startMoment && startMoment.time !== null ? zoneOf(startMoment, clock, '') : 'floating'
    const keys = replaced.get(uid) ?? new Set<string>()
    keys.add(instanceKey(moment, clock, zone))
    replaced.set(uid, keys)
  }

  let privateCount = 0
  const found: Omit<CalendarEntry, 'id'>[] = []
  for (const event of events) {
    const status = first(event, 'STATUS')?.value.toUpperCase()
    if (status === 'CANCELLED') continue
    const visibility = first(event, 'CLASS')?.value.toUpperCase()
    if (visibility === 'PRIVATE' || visibility === 'CONFIDENTIAL') {
      privateCount += 1
      continue
    }
    const start = first(event, 'DTSTART')
    const startMoment = start ? parseMoment(start.value, start.params) : null
    if (!startMoment) continue
    const title = text(first(event, 'SUMMARY')?.value ?? '').trim()
    const description = text(first(event, 'DESCRIPTION')?.value ?? '').trim()
    const link = redirectUrlSchema.safeParse(text(first(event, 'URL')?.value ?? '').trim())
    const allDay = startMoment.time === null
    const zone = allDay ? 'floating' : zoneOf(startMoment, clock, title)

    // Length: whole days for all-day events, minutes for timed ones.
    const end = first(event, 'DTEND')
    const endMoment = end ? parseMoment(end.value, end.params) : null
    const duration = first(event, 'DURATION')
    let lengthDays = 1
    let lengthMinutes = 0
    if (allDay) {
      if (endMoment) lengthDays = Math.max(1, daysBetween(startMoment.date, endMoment.date))
      else if (duration)
        lengthDays = Math.max(1, Math.round((durationMinutes(duration.value) ?? 0) / 1440))
    } else if (endMoment && endMoment.time !== null) {
      const endZone = zoneOf(endMoment, clock, title)
      const startAt = instantOf(
        `${startMoment.date}T${startMoment.time}`,
        zone === 'floating' ? clock.siteZone : zone,
      )
      const endAt = instantOf(
        `${endMoment.date}T${endMoment.time}`,
        endZone === 'floating' ? clock.siteZone : endZone,
      )
      lengthMinutes = Math.max(0, Math.round((endAt - startAt) / 60_000))
    } else if (duration) {
      lengthMinutes = Math.max(0, durationMinutes(duration.value) ?? 0)
    }

    const closed =
      allDay &&
      (options.rule === 'allDay' || (options.rule === 'keyword' && title.includes(options.keyword)))
    const instances: Instance[] = []
    const rrule = first(event, 'RRULE')
    const isOverride = first(event, 'RECURRENCE-ID') !== undefined
    if (rrule && !isOverride) {
      const rule = parseRule(rrule.value)
      if (!rule) {
        clock.warn({ code: 'rule', title })
        continue
      }
      const uid = first(event, 'UID')?.value ?? ''
      const excluded = new Set(replaced.get(uid))
      for (const exdate of event.filter((property) => property.name === 'EXDATE')) {
        for (const value of exdate.value.split(',')) {
          const moment = parseMoment(value, exdate.params)
          if (moment) excluded.add(instanceKey(moment, clock, zone))
        }
      }
      const untilKey = rule.until ? instanceKey(rule.until, clock, zone) : null
      // The site's last day, on the event's clock, with a day to spare for zones.
      const lastDate = addDays(options.to, 1)
      let made = 0
      let guard = 0
      for (const date of ruleDates(startMoment.date, rule, lastDate)) {
        guard += 1
        if (guard > 20_000) break
        const key = allDay ? date : `${date}T${startMoment.time}`
        if (untilKey !== null && (allDay ? date > untilKey.slice(0, 10) : key > untilKey)) break
        made += 1
        if (rule.count !== null && made > rule.count) break
        if (!excluded.has(key)) instances.push({ date, time: startMoment.time })
      }
    } else {
      instances.push({ date: startMoment.date, time: startMoment.time })
    }

    for (const instance of instances) {
      let entry: Omit<CalendarEntry, 'id'>
      if (allDay) {
        const endDate = addDays(instance.date, Math.min(lengthDays, CALENDAR_ENTRY_MAX_DAYS) - 1)
        entry = {
          kind: closed ? 'closed' : 'event',
          title: title.slice(0, 120) || (closed ? '' : '(無題)'),
          description: description.slice(0, 2000),
          startDate: instance.date,
          endDate,
          allDay: true,
          startTime: null,
          endTime: null,
          url: link.success ? link.data : null,
          published: true,
          bookingFormId: null,
          capacity: null,
          createdAt: '',
          updatedAt: '',
          imported: true,
        }
      } else {
        const startWall = onSiteClock(`${instance.date}T${instance.time}`, zone, clock)
        const endWall = addMinutes(startWall, lengthMinutes)
        let endDate = endWall.slice(0, 10)
        let endTime: string | null = endWall.slice(11)
        const startDate = startWall.slice(0, 10)
        const startTime = startWall.slice(11)
        if (endTime === '00:00' && endDate > startDate) {
          // Ends at midnight: the evening before is its last day.
          endDate = addDays(endDate, -1)
          endTime = null
        }
        if (endDate === startDate && endTime !== null && endTime <= startTime) endTime = null
        if (daysBetween(startDate, endDate) >= CALENDAR_ENTRY_MAX_DAYS) {
          endDate = addDays(startDate, CALENDAR_ENTRY_MAX_DAYS - 1)
        }
        entry = {
          kind: 'event',
          title: title.slice(0, 120) || '(無題)',
          description: description.slice(0, 2000),
          startDate,
          endDate,
          allDay: false,
          startTime,
          endTime,
          url: link.success ? link.data : null,
          published: true,
          bookingFormId: null,
          capacity: null,
          createdAt: '',
          updatedAt: '',
          imported: true,
        }
      }
      if (entry.startDate <= options.to && entry.endDate >= options.from) found.push(entry)
    }
  }
  if (privateCount > 0) clock.warn({ code: 'private', count: privateCount })

  found.sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) ||
      Number(a.startTime !== null) - Number(b.startTime !== null) ||
      (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
      a.title.localeCompare(b.title),
  )
  if (found.length > options.max) clock.warn({ code: 'limit', count: found.length })
  const entries = found
    .slice(0, options.max)
    .map((entry, index) => ({ ...entry, id: -(index + 1) }))
  return { entries, warnings }
}
