import { KansoError } from '@kanso/core'
import { addMinutes, bookingStart, canCancel, daysBetween, nowIn } from '@kanso/shared'
import type { Context } from 'hono'
import type { AppEnv } from '../env.ts'
import { bookingPagePath } from '../forms/booking.ts'
import { notifyBooking } from '../forms/notify.ts'
import { formatters } from './calendar.tsx'
import { loadSiteContext } from './context.ts'

/**
 * A booking's own page, `/_booking/<token>` (Phase 20 T121): what was booked,
 * its state, and a button to cancel until the form's deadline. The token is
 * the only key, so the page is never cached, indexed or sent as a referrer.
 */
export async function bookingPage(
  c: Context<AppEnv>,
  token: string,
  options: { error?: string; status?: 409 } = {},
) {
  c.header('cache-control', 'no-store')
  c.header('referrer-policy', 'no-referrer')
  c.header('x-robots-tag', 'noindex')
  const [ctx, details] = await Promise.all([
    loadSiteContext(c.var.kanso, c.env.SITE_URL),
    c.var.kanso.bookings.findByToken(token),
  ])
  const m = ctx.messages.booking
  const f = formatters(ctx.locale)
  const meta = ctx.meta({ title: m.pageTitle, path: '/_booking', noindex: true })
  const layout = (body: unknown, status: 200 | 404 | 409) =>
    c.html(
      <ctx.theme.Layout
        meta={meta}
        nav={ctx.nav}
        search={ctx.search}
        themeSettings={ctx.themeSettings}
        extras={ctx.siteExtras}
      >
        <section class="page kanso-booking-page">{body}</section>
      </ctx.theme.Layout>,
      status,
    )

  if (!details) {
    return layout(
      <>
        <h1>{m.pageTitle}</h1>
        <p>{m.notFound}</p>
      </>,
      404,
    )
  }

  const { booking, settings } = details
  const done = c.req.query('done') !== undefined
  const justCancelled = c.req.query('cancelled') !== undefined && booking.status === 'cancelled'
  const cancellable = canCancel(booking, settings, nowIn(ctx.timeZone))
  const deadline = addMinutes(bookingStart(booking), -settings.cancelHours * 60)

  const rows: [string, string][] = [[m.form, details.form.name]]
  if (settings.mode === 'day' || (booking.startTime === null && booking.calendarEntryId === null)) {
    const length = daysBetween(booking.startDate, booking.endDate) + 1
    rows.push([
      m.dates,
      length === 1
        ? f.day(booking.startDate)
        : `${f.day(booking.startDate)} – ${f.day(booking.endDate)} (${m.days(length)})`,
    ])
  } else if (booking.calendarEntryId !== null) {
    const time = booking.startTime ? ` ${booking.startTime}` : ''
    rows.push([m.event, `${details.eventTitle ?? ''} (${f.day(booking.startDate)}${time})`])
  } else {
    rows.push([m.when, `${f.day(booking.startDate)} ${booking.startTime} – ${booking.endTime}`])
  }
  if (details.staffName) rows.push([m.staff, details.staffName])
  if (booking.quantity > 1 || settings.maxQuantity > 1) {
    const label = settings.quantityLabel || (settings.mode === 'day' ? m.units : m.quantity)
    rows.push([label, String(booking.quantity)])
  }
  rows.push([m.statusLabel, m.status[booking.status]])

  const heading = done
    ? booking.status === 'pending'
      ? m.pendingHeading
      : m.doneHeading
    : m.pageTitle
  return layout(
    <>
      <h1>{heading}</h1>
      {done && booking.status === 'pending' && <p>{m.pendingNote}</p>}
      {done && details.form.successMessage && (
        <p class="kanso-booking__message">{details.form.successMessage}</p>
      )}
      {justCancelled && <p role="status">{m.cancelled}</p>}
      {options.error && (
        <p class="kanso-form__error" role="alert">
          {options.error}
        </p>
      )}
      <dl class="kanso-booking__summary">
        <dt>{m.code}</dt>
        <dd>
          <strong class="kanso-booking__code">{booking.code}</strong>
        </dd>
        {rows.map(([term, detail]) => (
          <>
            <dt>{term}</dt>
            <dd>{detail}</dd>
          </>
        ))}
      </dl>
      {booking.status !== 'cancelled' && <p class="kanso-booking__keep">{m.keepLink}</p>}
      {cancellable ? (
        <form
          method="post"
          action={bookingPagePath(token)}
          class="kanso-form kanso-booking__cancel"
        >
          <p>{m.cancelUntil(`${f.day(deadline.slice(0, 10))} ${deadline.slice(11)}`)}</p>
          <button type="submit">{m.cancel}</button>
        </form>
      ) : (
        booking.status !== 'cancelled' && <p>{m.cancelClosed}</p>
      )}
    </>,
    options.status ?? 200,
  )
}

/** Cancels through the link, then shows the page again (or why it could not). */
export async function cancelBooking(c: Context<AppEnv>, token: string) {
  c.header('cache-control', 'no-store')
  const site = await c.var.kanso.settings.site()
  try {
    const cancelled = await c.var.kanso.bookings.cancelByToken(token, nowIn(site.timezone))
    c.executionCtx.waitUntil(notifyBooking(c, cancelled.booking.id, 'cancelled'))
    return c.redirect(bookingPagePath(token, 'cancelled'), 303)
  } catch (error) {
    if (!(error instanceof KansoError)) throw error
    if (error.code === 'not_found') return bookingPage(c, token)
    if (error.code !== 'conflict') throw error
    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    return bookingPage(c, token, { error: ctx.messages.booking.cancelClosed, status: 409 })
  }
}
