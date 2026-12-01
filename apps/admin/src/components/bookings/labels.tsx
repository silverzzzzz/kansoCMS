import { type Booking, type BookingStatus, daysBetween, weekdayOf } from '@kanso/shared'
import { formatDayLabel, WEEKDAY_LABELS } from '../calendar/labels.ts'

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: '確認待ち',
  confirmed: '確定',
  cancelled: '取り消し',
}

const STATUS_TONES: Record<BookingStatus, string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-900',
  confirmed: 'border-green-300 bg-green-50 text-green-900',
  cancelled: 'border-neutral-300 bg-neutral-50 text-neutral-700',
}

/** A booking's state in a word, coloured so a list can be scanned. */
export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center border px-2 py-0.5 text-xs font-medium ${STATUS_TONES[status]}`}
    >
      {BOOKING_STATUS_LABELS[status]}
    </span>
  )
}

/** `12月7日(月)` */
export function dayWithWeekday(date: string): string {
  return `${formatDayLabel(date)}(${WEEKDAY_LABELS[weekdayOf(date)]})`
}

/**
 * When a booking is: `12月7日(月) 10:00–11:00` for a slot or an event,
 * `12月7日(月)〜12月8日(火) (2 日間)` for a stay.
 */
export function bookingWhen(
  booking: Pick<Booking, 'startDate' | 'endDate' | 'startTime' | 'endTime'>,
): string {
  const day = dayWithWeekday(booking.startDate)
  if (booking.startTime) {
    return `${day} ${booking.startTime}${booking.endTime ? `–${booking.endTime}` : ''}`
  }
  if (booking.endDate === booking.startDate) return day
  const length = daysBetween(booking.startDate, booking.endDate) + 1
  return `${day}〜${dayWithWeekday(booking.endDate)} (${length} 日間)`
}

/** Who or what the booking is with: the staff member or the event. */
export function bookingWith(booking: {
  staffName: string | null
  eventTitle: string | null
}): string {
  return booking.staffName ?? booking.eventTitle ?? ''
}
