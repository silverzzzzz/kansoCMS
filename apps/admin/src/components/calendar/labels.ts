import type { CalendarDay, CalendarEntryKind, TimeRange, Weekday } from '@kanso/shared'
import { WEEKDAYS } from '@kanso/shared'

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  sun: '日',
  mon: '月',
  tue: '火',
  wed: '水',
  thu: '木',
  fri: '金',
  sat: '土',
}

export const KIND_LABELS: Record<CalendarEntryKind, string> = {
  event: '予定',
  closed: '休業日',
  hours: '特別な営業時間',
}

/** The weekdays in display order. */
export function orderedWeekdays(weekStartsOn: 'sun' | 'mon'): Weekday[] {
  return weekStartsOn === 'mon' ? [...WEEKDAYS.slice(1), 'sun'] : [...WEEKDAYS]
}

/** `10:00–12:00、13:00–19:00` */
export function formatRanges(ranges: TimeRange[]): string {
  return ranges.map((range) => `${range.start}–${range.end}`).join('、')
}

/** `2026年12月` */
export function formatMonth(month: string): string {
  return `${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月`
}

/** `12月24日` */
export function formatDayLabel(date: string): string {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`
}

/** The opening state of a day in a few words. */
export function hoursLabel(day: CalendarDay): string | null {
  if (day.closed) return day.closedReason ? `休み (${day.closedReason})` : '休み'
  if (day.hours.length === 0) return null
  return `${day.specialHours ? '特別 ' : ''}${formatRanges(day.hours)}`
}

/** The time zone of the browser; the admin shows "today" where its user is. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}
