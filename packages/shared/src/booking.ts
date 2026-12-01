import { z } from 'zod'
import {
  addMinutes,
  CALENDAR_QUERY_MAX_DAYS,
  calendarDateSchema,
  daysBetween,
  weeklyHoursSchema,
} from './calendar.ts'
import type { FormField, SubmissionValues } from './forms.ts'

/**
 * Bookings (Phase 20). A booking form is a form (`forms.kind = 'booking'`)
 * with these settings: the visitor's fields, notifications and Turnstile are
 * the form's own. Dates and times are wall-clock text in the site's time
 * zone, like the calendar's.
 */
export const FORM_KINDS = ['contact', 'booking'] as const
export type FormKind = (typeof FORM_KINDS)[number]

/**
 * - `slot`: a start time on a day (a haircut, a consultation)
 * - `day`: one or more whole days (a room, a rental)
 * - `event`: a seat at a calendar event (a class, a seminar)
 */
export const BOOKING_MODES = ['slot', 'day', 'event'] as const
export type BookingMode = (typeof BOOKING_MODES)[number]

/** `none`: the slot's capacity counts bookings; `choose`: each staff member takes one at a time. */
export const STAFF_MODES = ['none', 'choose'] as const

/** Staff members a site may have, and a booking form may offer. */
export const MAX_STAFF = 100

export const bookingSettingsSchema = z
  .object({
    mode: z.enum(BOOKING_MODES).default('slot'),
    /** Slot mode: how long one booking lasts. */
    durationMinutes: z.number().int().min(5).max(720).default(60),
    /** Slot mode: start times are this far apart, from the opening time. */
    intervalMinutes: z.number().int().min(5).max(240).default(30),
    /** Slot mode without staff: bookings at the same time; day mode: units per day. */
    capacity: z.number().int().min(1).max(1000).default(1),
    staffMode: z.enum(STAFF_MODES).default('none'),
    /** Staff members a visitor may choose from (slot mode with `choose`), in no particular order. */
    staffIds: z
      .array(z.number().int().positive())
      .max(MAX_STAFF)
      .default([])
      .transform((ids) => [...new Set(ids)]),
    /** Day mode: the longest booking, in days. */
    maxDays: z.number().int().min(1).max(60).default(1),
    /** How many places one booking may take (people, rooms); 1 hides the question. */
    maxQuantity: z.number().int().min(1).max(50).default(1),
    /** What the visitor counts ("人数", "台数"); empty uses the site's own word. */
    quantityLabel: z.string().trim().max(40).default(''),
    /** The latest a booking may be made, in hours before it starts. */
    leadHours: z.number().int().min(0).max(720).default(2),
    /** How far ahead bookings are taken, in days. */
    horizonDays: z.number().int().min(1).max(366).default(60),
    /** Visitors may cancel until this many hours before the start. */
    cancelHours: z.number().int().min(0).max(720).default(24),
    /** `auto` confirms at once; `manual` waits for the site to confirm. */
    approval: z.enum(['auto', 'manual']).default('auto'),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'slot' && value.staffMode === 'choose' && value.staffIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['staffIds'],
        message: 'Choose at least one staff member',
      })
    }
  })
export type BookingSettings = z.infer<typeof bookingSettingsSchema>

// --- Staff --------------------------------------------------------------------

export const staffInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).default(''),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  /** Off: kept, but not offered to visitors. */
  active: z.boolean().default(true),
  /** Working hours per weekday; null works the business hours. */
  hours: weeklyHoursSchema.nullable().default(null),
})
export type StaffInput = z.input<typeof staffInputSchema>
export type StaffValues = z.output<typeof staffInputSchema>

export type StaffMember = StaffValues & { id: number; createdAt: string; updatedAt: string }

// --- Bookings -----------------------------------------------------------------

export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled'] as const
export type BookingStatus = (typeof BOOKING_STATUSES)[number]

/** Letters and digits that cannot be mistaken for one another (no 0/O, 1/I/L). */
export const BOOKING_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const BOOKING_CODE_LENGTH = 8

export type Booking = {
  id: number
  formId: number
  submissionId: number | null
  staffId: number | null
  calendarEntryId: number | null
  /** First day, `YYYY-MM-DD`. */
  startDate: string
  /** Last day (inclusive); the start date for slots and events. */
  endDate: string
  startTime: string | null
  endTime: string | null
  quantity: number
  status: BookingStatus
  code: string
  createdAt: string
  cancelledAt: string | null
}

/** What a visitor chooses before filling in the form. */
export const bookingChoiceSchema = z.object({
  date: calendarDateSchema,
  /** Slot mode. */
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** Slot mode with staff; absent or `any` lets the site choose. */
  staff: z.union([z.literal('any'), z.coerce.number().int().positive()]).optional(),
  /** Day mode. */
  days: z.coerce.number().int().min(1).max(60).optional(),
  /** Event mode: the calendar entry. */
  event: z.coerce.number().int().positive().optional(),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
})
export type BookingChoice = z.infer<typeof bookingChoiceSchema>

/** The most bookings one list answers with; the rest is reported as cut off. */
export const BOOKING_LIST_MAX = 1000

/** Bookings that touch `from`..`to` (inclusive), at most `CALENDAR_QUERY_MAX_DAYS` days. */
export const bookingListQuerySchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    formId: z.coerce.number().int().positive().optional(),
    status: z.enum(BOOKING_STATUSES).optional(),
  })
  .refine((range) => daysBetween(range.from, range.to) >= 0, {
    message: 'The end must not be before the start',
    path: ['to'],
  })
  .refine((range) => daysBetween(range.from, range.to) < CALENDAR_QUERY_MAX_DAYS, {
    message: `Ask for at most ${CALENDAR_QUERY_MAX_DAYS} days`,
    path: ['to'],
  })
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>

/** The admin confirms a booking that waits for it, or cancels one at any time. */
export const bookingStatusUpdateSchema = z.object({
  status: z.enum(['confirmed', 'cancelled']),
})

/** A booking as the admin lists it. */
export type BookingListItem = Booking & {
  formName: string
  formSlug: string
  staffName: string | null
  eventTitle: string | null
  /** Who booked, in a few words: the first answer to a text, email or phone field. */
  customer: string
}

/** One booking with the visitor's answers and the fields they answer. */
export type BookingDetail = BookingListItem & {
  fields: FormField[]
  answers: SubmissionValues
}

/** When a booking starts on the site's clock: its start time, or midnight of its first day. */
export function bookingStart(booking: Pick<Booking, 'startDate' | 'startTime'>): string {
  return `${booking.startDate}T${booking.startTime ?? '00:00'}`
}

/** Whether the visitor may still cancel at `now` (`YYYY-MM-DDTHH:MM` on the site's clock). */
export function canCancel(
  booking: Pick<Booking, 'startDate' | 'startTime' | 'status'>,
  settings: Pick<BookingSettings, 'cancelHours'>,
  now: string,
): boolean {
  if (booking.status === 'cancelled') return false
  return now <= addMinutes(bookingStart(booking), -settings.cancelHours * 60)
}

/** Minutes since midnight of `HH:MM`. */
export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

/** `HH:MM` of minutes since midnight (24:00 and later are clamped to 23:59). */
export function timeOf(minutes: number): string {
  const clamped = Math.min(Math.max(0, minutes), 24 * 60 - 1)
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`
}
