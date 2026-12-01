import { type Kanso, KansoError } from '@kanso/core'
import {
  type BookingChoice,
  bookingChoiceSchema,
  bookingSettingsSchema,
  type ChoiceProblem,
  choiceRange,
  type ResolvedBooking,
  resolveChoice,
  type SubmissionValues,
} from '@kanso/shared'
import type { Context } from 'hono'
import type { AppEnv } from '../env.ts'
import type { SiteMessages } from '../i18n.ts'
import { enforceRateLimit } from '../rate-limit.ts'
import { draftValues } from '../site/forms.tsx'
import { notifySubmission } from './notify.ts'
import { isFormError, type PublicForm, requestCountry } from './submit.ts'
import { turnstileConfig, verifyTurnstile } from './turnstile.ts'

/**
 * The posted steps of a booking form (Phase 20 T121). The visitor's choice
 * travels in `_date`, `_time`, `_staff`, `_days`, `_event` and `_quantity`
 * (field names cannot start with `_`); `_step` says what the button asked:
 * `confirm` checks everything and shows it back, `book` checks it again and
 * stores it, `edit` goes back to the fields.
 */
export const CHOICE_FIELDS = {
  date: '_date',
  time: '_time',
  staff: '_staff',
  days: '_days',
  event: '_event',
  quantity: '_quantity',
} as const

/** A choice as settled against the availability, for showing it back. */
export type SettledChoice = {
  booking: ResolvedBooking
  staffName: string | null
  eventTitle: string | null
}

export type BookingPostState = {
  step: 'details' | 'confirm' | 'done'
  /** Null when the posted choice could not be read. */
  choice: BookingChoice | null
  settled?: SettledChoice
  values: SubmissionValues
  /** Absent when there is nothing to report (an empty list means "something is wrong"). */
  errors?: { path: string; message: string }[]
}

/**
 * A stored booking sends the visitor to its own page (`/_booking/<token>`):
 * reloading cannot book twice, and the address bar holds the link to keep.
 * The honeypot gets a plain thank-you (`step: 'done'`) and stores nothing.
 */
export type BookingPostOutcome =
  | { redirectTo: string }
  | { state: BookingPostState; status?: 409 | 422 | 429; retryAfter?: number }

/** Where a stored booking is shown and can be cancelled; `notice` says what just happened. */
export function bookingPagePath(token: string, notice?: 'done' | 'cancelled'): string {
  return `/_booking/${token}${notice ? `?${notice}` : ''}`
}

type BookingContext = { messages: SiteMessages; timeZone: string }

export function postedChoice(raw: Record<string, unknown>): BookingChoice | null {
  const pick = (key: string) => {
    const value = raw[key]
    return typeof value === 'string' && value !== '' ? value : undefined
  }
  const result = bookingChoiceSchema.safeParse({
    date: pick(CHOICE_FIELDS.date),
    time: pick(CHOICE_FIELDS.time),
    staff: pick(CHOICE_FIELDS.staff),
    days: pick(CHOICE_FIELDS.days),
    event: pick(CHOICE_FIELDS.event),
    quantity: pick(CHOICE_FIELDS.quantity) ?? 1,
  })
  return result.success ? result.data : null
}

/** The visitor's own fields: everything not starting with `_` and not Turnstile's. */
function fieldValues(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(raw).filter(([key]) => !key.startsWith('_') && key !== 'cf-turnstile-response'),
  )
}

type Availability = Awaited<ReturnType<Kanso['bookings']['availability']>>

/**
 * Settles a choice against the availability (`resolveChoice`) and names what
 * the visitor sees about it; or says why it cannot be booked. "No
 * preference" keeps no staff name until the booking is stored.
 */
export function settleChoice(
  availability: Availability,
  choice: BookingChoice,
): SettledChoice | ChoiceProblem {
  const result = resolveChoice(availability.days, availability.settings, choice)
  if (!result.ok) return result.problem
  const wantsStaff = choice.staff !== undefined && choice.staff !== 'any'
  return {
    booking: result.booking,
    staffName: wantsStaff
      ? (availability.staff.find((member) => member.id === result.booking.staffId)?.name ?? null)
      : null,
    eventTitle:
      availability.days
        .flatMap((day) => day.events)
        .find((event) => event.entryId === result.booking.calendarEntryId)?.title ?? null,
  }
}

export function problemMessage(problem: ChoiceProblem, messages: SiteMessages['booking']) {
  if (problem === 'full') return messages.errorFull
  if (problem === 'unavailable') return messages.errorUnavailable
  return messages.errorInvalid
}

export async function bookingPost(
  c: Context<AppEnv>,
  form: PublicForm,
  raw: Record<string, unknown>,
  ctx: BookingContext,
): Promise<BookingPostOutcome> {
  const m = ctx.messages.booking
  const values = draftValues(form, raw)
  const choice = postedChoice(raw)
  if (!choice) {
    return {
      state: {
        step: 'details',
        choice: null,
        values,
        errors: [{ path: '', message: m.errorInvalid }],
      },
      status: 422,
    }
  }
  const step = raw._step === 'book' ? 'book' : raw._step === 'edit' ? 'edit' : 'confirm'
  const honeypot = raw._hp
  if (typeof honeypot === 'string' && honeypot !== '') {
    return { state: { step: 'done', choice, values } }
  }

  if (step === 'book') {
    try {
      await enforceRateLimit(c, 'form', ctx.messages.form.rateLimited)
    } catch (error) {
      if (!(error instanceof KansoError) || error.code !== 'rate_limited') throw error
      const retryAfter = (error.details as { retryAfter?: number } | undefined)?.retryAfter
      return {
        state: { step: 'details', choice, values, errors: [{ path: '', message: error.message }] },
        status: 429,
        ...(retryAfter === undefined ? {} : { retryAfter }),
      }
    }
  }

  const settings = bookingSettingsSchema.parse(form.bookingJson ?? {})
  const availability = await c.var.kanso.bookings.availability(
    form,
    choiceRange(choice, settings),
    {
      timeZone: ctx.timeZone,
    },
  )
  if (!availability.calendarEnabled) {
    return {
      state: { step: 'details', choice, values, errors: [{ path: '', message: m.notTaking }] },
      status: 422,
    }
  }
  const settled = settleChoice(availability, choice)
  if (typeof settled === 'string') {
    return {
      state: {
        step: 'details',
        choice,
        values,
        errors: [{ path: '', message: problemMessage(settled, m) }],
      },
      status: settled === 'full' ? 409 : 422,
    }
  }
  if (step === 'edit') return { state: { step: 'details', choice, settled, values } }

  let checked: SubmissionValues
  try {
    checked = c.var.kanso.forms.validateSubmission(form, fieldValues(raw), ctx.messages.validation)
  } catch (error) {
    if (!(error instanceof KansoError) || error.code !== 'validation') throw error
    const errors = Array.isArray(error.details)
      ? error.details.filter(isFormError)
      : [{ path: '', message: error.message }]
    return { state: { step: 'details', choice, settled, values, errors }, status: 422 }
  }
  if (step === 'confirm') return { state: { step: 'confirm', choice, settled, values } }

  const remoteIp = c.req.header('cf-connecting-ip') ?? null
  if (form.turnstile) {
    const config = await turnstileConfig(c)
    const token =
      typeof raw['cf-turnstile-response'] === 'string' ? raw['cf-turnstile-response'] : null
    try {
      if (!config) throw KansoError.validation(ctx.messages.form.turnstileUnconfigured)
      await verifyTurnstile(config.secretKey, token, remoteIp, ctx.messages.form.turnstileFailed)
    } catch (error) {
      if (!(error instanceof KansoError) || error.code !== 'validation') throw error
      return {
        state: {
          step: 'confirm',
          choice,
          settled,
          values,
          errors: [{ path: '', message: error.message }],
        },
        status: 422,
      }
    }
  }

  try {
    const created = await c.var.kanso.bookings.create(form, settled.booking, {
      values: checked,
      meta: {
        ip: remoteIp,
        userAgent: c.req.header('user-agent') ?? null,
        referrer: c.req.header('referer') ?? null,
        country: requestCountry(c.req.raw),
      },
    })
    const kanso = c.var.kanso
    c.executionCtx.waitUntil(
      kanso.forms.submissions
        .get(form.id, created.submissionId)
        .then((submission) => notifySubmission(c, form, submission))
        .catch(() => undefined),
    )
    return { redirectTo: bookingPagePath(created.token, 'done') }
  } catch (error) {
    if (!(error instanceof KansoError) || error.code !== 'conflict') throw error
    return {
      state: { step: 'details', choice, values, errors: [{ path: '', message: m.errorFull }] },
      status: 409,
    }
  }
}
