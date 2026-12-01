import {
  buildBookingNotification,
  buildSubmissionNotification,
  type SubmissionNotification,
} from '@kanso/core'
import { ADMIN_PATH, type FormField, notifyToAddresses, type SubmissionValues } from '@kanso/shared'
import type { Context } from 'hono'
import type { AppEnv } from '../env.ts'
import type { PublicForm, Submission } from './submit.ts'

export type NotifyResult =
  | { skipped: 'no_from' | 'no_recipients' }
  | { sent: number; failed: number }

/** What a failed mail is logged with: the event name and the ids to look it up by. */
type FailureContext = { event: string } & Record<string, number | string>

function errorDetails(error: unknown): { message: string; code?: string } {
  if (!(error instanceof Error)) return { message: 'Unknown error' }
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined
  return { message: error.message, ...(code ? { code } : {}) }
}

function logFailure(context: FailureContext, error: unknown): void {
  console.error(JSON.stringify({ level: 'error', ...context, ...errorDetails(error) }))
}

function notificationValues(form: PublicForm, submission: Submission): SubmissionValues {
  const values: SubmissionValues = {}
  for (const field of form.fieldsJson) {
    const value = submission.dataJson[field.name]
    if (typeof value === 'string' || typeof value === 'boolean' || Array.isArray(value)) {
      values[field.name] = value
    }
  }
  return values
}

/** The visitor's address, so the shop can answer the mail directly. */
function replyToAddress(fields: FormField[], answers: Record<string, unknown>): string | undefined {
  for (const field of fields) {
    if (field.type !== 'email') continue
    const value = answers[field.name]
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return undefined
}

/**
 * Mails the shop: the form's own recipients, or the site's when the form has
 * none, from the address in 設定 → フォーム. Never throws; failures are logged.
 */
async function mailShop(
  c: Context<AppEnv>,
  form: { notifyTo: string },
  build: (siteTitle: string) => SubmissionNotification,
  replyTo: string | undefined,
  failure: FailureContext,
): Promise<NotifyResult> {
  try {
    const settings = await c.var.kanso.settings.forms()
    if (settings.fromEmail === '') return { skipped: 'no_from' }

    const formRecipients = notifyToAddresses(form.notifyTo)
    const recipients =
      formRecipients.length > 0 ? formRecipients : notifyToAddresses(settings.notifyTo)
    if (recipients.length === 0) return { skipped: 'no_recipients' }

    const site = await c.var.kanso.settings.site()
    const notification = build(site.title)
    const from = { email: settings.fromEmail, name: settings.fromName || site.title }
    let sent = 0
    let failed = 0

    for (const recipient of recipients) {
      try {
        await c.env.EMAIL.send({
          to: recipient,
          from,
          ...(replyTo ? { replyTo } : {}),
          ...notification,
        })
        sent += 1
      } catch (error) {
        failed += 1
        logFailure(failure, error)
      }
    }

    return { sent, failed }
  } catch (error) {
    logFailure(failure, error)
    return { sent: 0, failed: 1 }
  }
}

export function notifySubmission(
  c: Context<AppEnv>,
  form: PublicForm,
  submission: Submission,
): Promise<NotifyResult> {
  const adminUrl = `${c.env.SITE_URL}${ADMIN_PATH}/forms/${form.id}/submissions/${submission.id}`
  return mailShop(
    c,
    form,
    (siteTitle) =>
      buildSubmissionNotification({
        form: { name: form.name, fields: form.fieldsJson },
        values: notificationValues(form, submission),
        submissionId: submission.id,
        siteTitle,
        adminUrl,
      }),
    replyToAddress(form.fieldsJson, submission.dataJson),
    { event: 'form_notify_failed', formId: form.id, submissionId: submission.id },
  )
}

/**
 * Tells the shop about a booking a visitor made or cancelled through the link
 * (Phase 20 T123). What the admin does itself is not mailed.
 */
export async function notifyBooking(
  c: Context<AppEnv>,
  bookingId: number,
  event: 'booked' | 'cancelled',
): Promise<NotifyResult> {
  const failure = { event: 'booking_notify_failed', bookingId }
  try {
    const booking = await c.var.kanso.bookings.get(bookingId)
    const form = await c.var.kanso.forms.get(booking.formId)
    const adminUrl = `${c.env.SITE_URL}${ADMIN_PATH}/bookings/${booking.id}`
    return mailShop(
      c,
      form,
      (siteTitle) => buildBookingNotification({ event, booking, siteTitle, adminUrl }),
      replyToAddress(booking.fields, booking.answers),
      failure,
    )
  } catch (error) {
    logFailure(failure, error)
    return { sent: 0, failed: 1 }
  }
}
