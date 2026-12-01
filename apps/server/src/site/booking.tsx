import type { Kanso } from '@kanso/core'
import {
  type AvailabilityDay,
  type AvailableSlot,
  addDays,
  addMonths,
  availabilityLevel,
  type BookingChoice,
  type BookingSettings,
  bookingSettingsSchema,
  daysBetween,
  isCalendarDate,
  monthWeeks,
  type SubmissionValues,
  submissionValueText,
  todayIn,
  WEEKDAYS,
} from '@kanso/shared'
import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import type { AppEnv } from '../env.ts'
import {
  type BookingPostState,
  CHOICE_FIELDS,
  problemMessage,
  type SettledChoice,
  settleChoice,
} from '../forms/booking.ts'
import type { PublicForm } from '../forms/submit.ts'
import type { SiteMessages } from '../i18n.ts'
import { type Formatters, formatters } from './calendar.tsx'
import type { SiteRequestContext } from './context.ts'
import { FormFields, Honeypot, splitErrors } from './forms.tsx'

/**
 * The visitor's side of a booking form (Phase 20 T121), in place of the form
 * block. No JavaScript: each choice is a link that adds to the page's query
 * (`?booking=<form>&date=…&time=…`), and the last steps are posted forms.
 * Pages showing it are never cached, so the places shown are current.
 */
export const BOOKING_PARAM = 'booking'

/** The ○△×- of a booking calendar; the words are read out instead. */
const MARKS = { open: '○', few: '△', full: '×', closed: '－' } as const

type Availability = Awaited<ReturnType<Kanso['bookings']['availability']>>
type Messages = SiteMessages['booking']

export type BookingPageContext = Pick<
  SiteRequestContext,
  'messages' | 'timeZone' | 'locale' | 'origin'
>

/** What the page's query has chosen so far. */
type StepQuery = {
  month?: string
  date?: string
  time?: string
  staff?: 'any' | number
  days?: number
  event?: number
}

type View = {
  form: PublicForm
  settings: BookingSettings
  id: string
  action: string
  m: Messages
  f: Formatters
  ctx: BookingPageContext
  turnstileSiteKey: string | null
  link: (query: StepQuery) => string
}

function stepQuery(c: Context<AppEnv>, slug: string): StepQuery {
  if (c.req.query(BOOKING_PARAM) !== slug) return {}
  const value = (name: string) => c.req.query(name) ?? ''
  const positive = (text: string) => (/^[1-9]\d{0,8}$/.test(text) ? Number(text) : undefined)
  const month = value('month')
  const staff = value('staff')
  return {
    month: /^\d{4}-\d{2}$/.test(month) && isCalendarDate(`${month}-01`) ? month : undefined,
    date: isCalendarDate(value('date')) ? value('date') : undefined,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(value('time')) ? value('time') : undefined,
    staff: staff === 'any' ? 'any' : positive(staff),
    days: positive(value('days')),
    event: positive(value('event')),
  }
}

/** Where a failed posted choice sends the visitor back to. */
function queryOfChoice(choice: BookingChoice | null, settings: BookingSettings): StepQuery {
  if (!choice) return {}
  if (settings.mode === 'event') return { month: choice.date.slice(0, 7) }
  return { date: choice.date }
}

function quantityLabel(view: View): string {
  return (
    view.settings.quantityLabel || (view.settings.mode === 'day' ? view.m.units : view.m.quantity)
  )
}

/** The months bookings can be chosen in: this one to the one the horizon reaches. */
function monthBounds(today: string, settings: BookingSettings) {
  return { first: today.slice(0, 7), last: addDays(today, settings.horizonDays).slice(0, 7) }
}

function clampMonth(month: string | undefined, bounds: { first: string; last: string }) {
  if (!month || month < bounds.first) return bounds.first
  return month > bounds.last ? bounds.last : month
}

function monthRange(month: string) {
  return { from: `${month}-01`, to: addDays(`${addMonths(month, 1)}-01`, -1) }
}

function ErrorNote({ error }: { error: string | undefined }) {
  return error ? (
    <p class="kanso-form__error" role="alert">
      {error}
    </p>
  ) : null
}

function Heading({ children }: { children: string }) {
  return <h2 class="kanso-booking__heading">{children}</h2>
}

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <p class="kanso-booking__back">
      <a href={href} rel="nofollow">
        ← {label}
      </a>
    </p>
  )
}

function MonthNav({
  view,
  month,
  bounds,
}: {
  view: View
  month: string
  bounds: { first: string; last: string }
}) {
  const previous = addMonths(month, -1)
  const next = addMonths(month, 1)
  return (
    <div class="kanso-booking__month">
      {previous >= bounds.first ? (
        <a href={view.link({ month: previous })} rel="nofollow">
          ← {view.m.previousMonth}
        </a>
      ) : (
        <span />
      )}
      <p class="kanso-booking__month-title">{view.f.month(month)}</p>
      {next <= bounds.last ? (
        <a href={view.link({ month: next })} rel="nofollow">
          {view.m.nextMonth} →
        </a>
      ) : (
        <span />
      )}
    </div>
  )
}

function Legend({ m }: { m: Messages }) {
  return (
    <p class="kanso-booking__legend">
      {(['open', 'few', 'full', 'closed'] as const).map((level) => (
        <span>
          {MARKS[level]} {m.levels[level]}
        </span>
      ))}
    </p>
  )
}

function DateGrid({
  view,
  month,
  bounds,
  availability,
  error,
}: {
  view: View
  month: string
  bounds: { first: string; last: string }
  availability: Availability
  error?: string
}) {
  const { f, m } = view
  const weekStartsOn = availability.weekStartsOn
  const order = weekStartsOn === 'mon' ? [...WEEKDAYS.slice(1), 'sun' as const] : WEEKDAYS
  const byDate = new Map(availability.days.map((day) => [day.date, day]))
  return (
    <>
      <Heading>{m.chooseDate}</Heading>
      <ErrorNote error={error} />
      <MonthNav view={view} month={month} bounds={bounds} />
      <table class="kanso-booking__calendar">
        <thead>
          <tr>
            {order.map((weekday) => (
              <th scope="col" abbr={f.weekdayLong(weekday)}>
                {f.weekdayShort(weekday)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month, weekStartsOn).map((week) => (
            <tr>
              {week.map((date) => {
                if (!date.startsWith(month)) return <td class="is-outside" />
                const day = byDate.get(date)
                const level = day ? availabilityLevel(day) : 'closed'
                const content = (
                  <>
                    <span class="kanso-booking__date">{Number(date.slice(8, 10))}</span>
                    <span class="kanso-booking__mark" aria-hidden="true">
                      {MARKS[level]}
                    </span>
                    <span class="visually-hidden">{m.levels[level]}</span>
                  </>
                )
                return (
                  <td class={`is-${level}`}>
                    {level === 'open' || level === 'few' ? (
                      <a href={view.link({ date })} rel="nofollow">
                        {content}
                      </a>
                    ) : (
                      <span>{content}</span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <Legend m={m} />
    </>
  )
}

function EventList({
  view,
  month,
  bounds,
  availability,
  error,
}: {
  view: View
  month: string
  bounds: { first: string; last: string }
  availability: Availability
  error?: string
}) {
  const { f, m } = view
  const events = availability.days.flatMap((day) =>
    day.events.map((event) => ({ date: day.date, event })),
  )
  return (
    <>
      <Heading>{m.chooseEvent}</Heading>
      <ErrorNote error={error} />
      <MonthNav view={view} month={month} bounds={bounds} />
      {events.length > 0 ? (
        <ul class="kanso-booking__options">
          {events.map(({ date, event }) => {
            const content = (
              <>
                <span class="kanso-booking__when">
                  {f.day(date)}
                  {event.startTime ? ` ${event.startTime}` : ''}
                </span>
                <strong>{event.title}</strong>
                <span class="kanso-booking__note">
                  {event.remaining > 0 ? m.remaining(event.remaining) : m.full}
                </span>
              </>
            )
            return (
              <li>
                {event.remaining > 0 ? (
                  <a
                    class="kanso-booking__option"
                    href={view.link({ date, event: event.entryId })}
                    rel="nofollow"
                  >
                    {content}
                  </a>
                ) : (
                  <span class="kanso-booking__option is-full">{content}</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p class="kanso-booking__empty">{m.noEvents}</p>
      )}
    </>
  )
}

function TimeStep({ view, day, error }: { view: View; day: AvailabilityDay; error?: string }) {
  const { f, m, settings } = view
  const counted = settings.staffMode === 'none' && settings.capacity > 1
  return (
    <>
      <Heading>{m.chooseTime}</Heading>
      <ErrorNote error={error} />
      <p class="kanso-booking__picked">{f.day(day.date)}</p>
      {day.slots.length > 0 ? (
        <ul class="kanso-booking__options kanso-booking__options--times">
          {day.slots.map((slot) => {
            const time = `${slot.start} – ${slot.end}`
            return (
              <li>
                {slot.remaining > 0 ? (
                  <a
                    class="kanso-booking__option"
                    href={view.link({ date: day.date, time: slot.start })}
                    rel="nofollow"
                  >
                    <span class="kanso-booking__when">{time}</span>
                    {counted && (
                      <span class="kanso-booking__note">{m.remaining(slot.remaining)}</span>
                    )}
                  </a>
                ) : (
                  <span class="kanso-booking__option is-full">
                    <span class="kanso-booking__when">{time}</span>
                    <span class="kanso-booking__note">{m.full}</span>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p class="kanso-booking__empty">{m.noSlots}</p>
      )}
      <BackLink href={view.link({ month: day.date.slice(0, 7) })} label={m.changeChoice} />
    </>
  )
}

function StaffStep({
  view,
  date,
  slot,
  staff,
}: {
  view: View
  date: string
  slot: AvailableSlot
  staff: Availability['staff']
}) {
  const { f, m } = view
  const free = staff.filter((member) => slot.staffIds.includes(member.id))
  const at = (choice: 'any' | number) => view.link({ date, time: slot.start, staff: choice })
  return (
    <>
      <Heading>{m.chooseStaff}</Heading>
      <p class="kanso-booking__picked">
        {f.day(date)} {slot.start} – {slot.end}
      </p>
      <ul class="kanso-booking__options">
        <li>
          <a class="kanso-booking__option" href={at('any')} rel="nofollow">
            <strong>{m.anyStaff}</strong>
            <span class="kanso-booking__note">{m.anyStaffHint}</span>
          </a>
        </li>
        {free.map((member) => (
          <li>
            <a class="kanso-booking__option" href={at(member.id)} rel="nofollow">
              <strong>{member.name}</strong>
              {member.description && <span class="kanso-booking__note">{member.description}</span>}
            </a>
          </li>
        ))}
      </ul>
      <BackLink href={view.link({ date })} label={m.changeChoice} />
    </>
  )
}

function DaysStep({
  view,
  date,
  days,
  error,
}: {
  view: View
  date: string
  days: AvailabilityDay[]
  error?: string
}) {
  const { f, m, settings } = view
  // A longer stay includes every shorter one, so the first day without room ends the list.
  const lengths: number[] = []
  for (const [index, day] of days.entries()) {
    if (index >= settings.maxDays || day.unavailable || day.remaining === 0) break
    lengths.push(index + 1)
  }
  return (
    <>
      <Heading>{m.chooseDays}</Heading>
      <ErrorNote error={error} />
      <p class="kanso-booking__picked">{f.day(date)}</p>
      {lengths.length > 0 ? (
        <ul class="kanso-booking__options">
          {lengths.map((length) => (
            <li>
              <a
                class="kanso-booking__option"
                href={view.link({ date, days: length })}
                rel="nofollow"
              >
                <strong>{m.days(length)}</strong>
                <span class="kanso-booking__note">{m.until(f.day(addDays(date, length - 1)))}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class="kanso-booking__empty">{m.errorUnavailable}</p>
      )}
      <BackLink href={view.link({ month: date.slice(0, 7) })} label={m.changeChoice} />
    </>
  )
}

/** The chosen date, time, staff, stay or event, and the number booked. */
function Summary({
  view,
  settled,
  quantity,
}: {
  view: View
  settled: SettledChoice
  quantity?: number
}) {
  const { f, m, settings } = view
  const { booking } = settled
  const rows: [string, string][] = []
  if (settings.mode === 'slot') {
    rows.push([m.when, `${f.day(booking.startDate)} ${booking.startTime} – ${booking.endTime}`])
    if (settings.staffMode === 'choose') rows.push([m.staff, settled.staffName ?? m.anyStaff])
  } else if (settings.mode === 'day') {
    const length = daysBetween(booking.startDate, booking.endDate) + 1
    rows.push([
      m.dates,
      length === 1
        ? f.day(booking.startDate)
        : `${f.day(booking.startDate)} – ${f.day(booking.endDate)} (${m.days(length)})`,
    ])
  } else {
    const time = booking.startTime ? ` ${booking.startTime}` : ''
    rows.push([m.event, `${settled.eventTitle ?? ''} (${f.day(booking.startDate)}${time})`])
  }
  if (quantity !== undefined && settings.maxQuantity > 1) {
    rows.push([quantityLabel(view), String(quantity)])
  }
  return (
    <dl class="kanso-booking__summary">
      {rows.map(([term, detail]) => (
        <>
          <dt>{term}</dt>
          <dd>{detail}</dd>
        </>
      ))}
    </dl>
  )
}

function ChoiceInputs({ choice, quantity }: { choice: BookingChoice; quantity: boolean }) {
  return (
    <>
      <input type="hidden" name={CHOICE_FIELDS.date} value={choice.date} />
      {choice.time && <input type="hidden" name={CHOICE_FIELDS.time} value={choice.time} />}
      {choice.staff !== undefined && (
        <input type="hidden" name={CHOICE_FIELDS.staff} value={String(choice.staff)} />
      )}
      {choice.days !== undefined && (
        <input type="hidden" name={CHOICE_FIELDS.days} value={String(choice.days)} />
      )}
      {choice.event !== undefined && (
        <input type="hidden" name={CHOICE_FIELDS.event} value={String(choice.event)} />
      )}
      {quantity && (
        <input type="hidden" name={CHOICE_FIELDS.quantity} value={String(choice.quantity)} />
      )}
    </>
  )
}

/** The answers, carried from the confirmation back to the server unchanged. */
function HiddenValues({ form, values }: { form: PublicForm; values: SubmissionValues }) {
  return (
    <>
      {form.fieldsJson.flatMap((field) => {
        const value = values[field.name]
        if (Array.isArray(value)) {
          return value.map((item) => <input type="hidden" name={field.name} value={item} />)
        }
        if (typeof value === 'boolean') {
          return value ? [<input type="hidden" name={field.name} value="on" />] : []
        }
        return [<input type="hidden" name={field.name} value={value ?? ''} />]
      })}
    </>
  )
}

function changeLink(view: View, choice: BookingChoice): string {
  if (view.settings.mode === 'slot') return view.link({ date: choice.date })
  if (view.settings.mode === 'day' && view.settings.maxDays > 1) {
    return view.link({ date: choice.date })
  }
  return view.link({ month: choice.date.slice(0, 7) })
}

function DetailsStep({
  view,
  choice,
  settled,
  values,
  errors,
}: {
  view: View
  choice: BookingChoice
  settled: SettledChoice
  values?: SubmissionValues
  errors?: { path: string; message: string }[]
}) {
  const { form, m, settings, ctx } = view
  const { fieldErrors, formError } = splitErrors(form, errors, ctx.messages.form.genericError)
  const quantityId = `${view.id}-quantity`
  return (
    <>
      <Heading>{m.details}</Heading>
      <Summary view={view} settled={settled} />
      <BackLink href={changeLink(view, choice)} label={m.changeChoice} />
      <form
        method="post"
        action={`${view.action}#${view.id}`}
        class="kanso-form kanso-booking__form"
      >
        <input type="hidden" name="_form" value={form.slug} />
        <input type="hidden" name="_step" value="confirm" />
        <ChoiceInputs choice={choice} quantity={false} />
        <Honeypot label={ctx.messages.form.honeypotLabel} />
        <ErrorNote error={formError} />
        {settings.maxQuantity > 1 && (
          <div class="kanso-form__field">
            <label for={quantityId}>{quantityLabel(view)}</label>
            <select name={CHOICE_FIELDS.quantity} id={quantityId}>
              {Array.from({ length: settings.maxQuantity }, (_, index) => index + 1).map((n) => (
                <option value={String(n)} selected={n === choice.quantity}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
        <FormFields
          form={form}
          values={values}
          errors={fieldErrors}
          selectPlaceholder={ctx.messages.form.selectPlaceholder}
        />
        <button type="submit">{m.toConfirm}</button>
      </form>
    </>
  )
}

function ConfirmStep({
  view,
  choice,
  settled,
  values,
  errors,
}: {
  view: View
  choice: BookingChoice
  settled: SettledChoice
  values: SubmissionValues
  errors?: { path: string; message: string }[]
}) {
  const { form, m, ctx } = view
  const { formError } = splitErrors(form, errors, ctx.messages.form.genericError)
  const words = { yes: m.yes, no: m.no, separator: m.separator }
  return (
    <>
      <Heading>{m.confirm}</Heading>
      <ErrorNote error={formError} />
      <Summary view={view} settled={settled} quantity={choice.quantity} />
      <dl class="kanso-booking__summary">
        {form.fieldsJson.map((field) => (
          <>
            <dt>{field.label}</dt>
            <dd>{submissionValueText(field, values[field.name], words) || '—'}</dd>
          </>
        ))}
      </dl>
      {/* No fragment: a browser would carry it on to the booking's own page, whose address is kept. */}
      <form method="post" action={view.action} class="kanso-form kanso-booking__form">
        <input type="hidden" name="_form" value={form.slug} />
        <ChoiceInputs choice={choice} quantity={true} />
        <HiddenValues form={form} values={values} />
        <Honeypot label={ctx.messages.form.honeypotLabel} />
        {form.turnstile && view.turnstileSiteKey && (
          <div class="cf-turnstile" data-sitekey={view.turnstileSiteKey}></div>
        )}
        <div class="kanso-booking__actions">
          <button type="submit" name="_step" value="book">
            {m.book}
          </button>
          <button type="submit" name="_step" value="edit" class="kanso-booking__secondary">
            {m.edit}
          </button>
        </div>
      </form>
    </>
  )
}

/** The step the query (or a failed post) points at, with the data it needs. */
async function choosingStep(
  c: Context<AppEnv>,
  view: View,
  query: StepQuery,
  error: string | undefined,
) {
  const { settings, m } = view
  const today = todayIn(view.ctx.timeZone)
  const bounds = monthBounds(today, settings)
  const load = (range: { from: string; to: string }) =>
    c.var.kanso.bookings.availability(view.form, range, { timeZone: view.ctx.timeZone })
  const notTaking = <p class="kanso-booking__notice">{m.notTaking}</p>

  const monthStep = async (month: string | undefined, message?: string) => {
    const shown = clampMonth(month, bounds)
    const availability = await load(monthRange(shown))
    if (!availability.calendarEnabled) return notTaking
    const props = { view, month: shown, bounds, availability, error: message }
    return settings.mode === 'event' ? <EventList {...props} /> : <DateGrid {...props} />
  }
  /** The details step for `choice`, or `fallback` when it cannot be booked now. */
  const detailsOr = async (
    choice: BookingChoice,
    fallback: (message: string) => Promise<Child>,
  ) => {
    const availability = await load({
      from: choice.date,
      to: addDays(choice.date, (choice.days ?? 1) - 1),
    })
    if (!availability.calendarEnabled) return notTaking
    const settled = settleChoice(availability, choice)
    if (typeof settled === 'string') return fallback(problemMessage(settled, m))
    return <DetailsStep view={view} choice={choice} settled={settled} />
  }

  const date = query.date
  if (settings.mode === 'event') {
    if (date && query.event) {
      return detailsOr({ date, event: query.event, quantity: 1 }, (message) =>
        monthStep(date.slice(0, 7), message),
      )
    }
    return monthStep(query.month ?? date?.slice(0, 7), error)
  }
  if (!date) return monthStep(query.month, error)

  if (settings.mode === 'day') {
    if (query.days === undefined && settings.maxDays > 1) {
      const availability = await load({ from: date, to: addDays(date, settings.maxDays - 1) })
      if (!availability.calendarEnabled) return notTaking
      return <DaysStep view={view} date={date} days={availability.days} error={error} />
    }
    return detailsOr({ date, days: query.days ?? 1, quantity: 1 }, (message) =>
      monthStep(date.slice(0, 7), message),
    )
  }

  const timeStep = async (message?: string) => {
    const availability = await load({ from: date, to: date })
    if (!availability.calendarEnabled) return notTaking
    const day = availability.days[0]
    if (!day) return monthStep(date.slice(0, 7), message)
    return <TimeStep view={view} day={day} error={message} />
  }
  if (!query.time) return timeStep(error)
  if (settings.staffMode === 'choose' && query.staff === undefined) {
    const availability = await load({ from: date, to: date })
    if (!availability.calendarEnabled) return notTaking
    const slot = availability.days[0]?.slots.find((candidate) => candidate.start === query.time)
    if (!slot || slot.remaining === 0) return timeStep(m.errorUnavailable)
    return <StaffStep view={view} date={date} slot={slot} staff={availability.staff} />
  }
  return detailsOr({ date, time: query.time, staff: query.staff, quantity: 1 }, timeStep)
}

/**
 * The booking form's current step as HTML: from the page's query, or from a
 * post that went wrong or needs confirming.
 */
export async function renderBookingForm(
  c: Context<AppEnv>,
  form: PublicForm,
  ctx: BookingPageContext,
  options: { action: string; turnstileSiteKey: string | null; post?: BookingPostState },
): Promise<string> {
  const id = `kanso-booking-${form.slug}`
  const settings = bookingSettingsSchema.parse(form.bookingJson ?? {})
  const view: View = {
    form,
    settings,
    id,
    action: options.action,
    m: ctx.messages.booking,
    f: formatters(ctx.locale),
    ctx,
    turnstileSiteKey: options.turnstileSiteKey,
    link: (query) => {
      const search = new URLSearchParams({ [BOOKING_PARAM]: form.slug })
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) search.set(key, String(value))
      }
      return `${options.action}?${search.toString()}#${id}`
    },
  }
  const post = options.post
  let body: Child
  if (post?.step === 'done') {
    body = (
      <div class="kanso-form kanso-form--success" role="status">
        <p>{form.successMessage || ctx.messages.form.successDefault}</p>
      </div>
    )
  } else if (post?.choice && post.settled && post.step === 'confirm') {
    body = (
      <ConfirmStep
        view={view}
        choice={post.choice}
        settled={post.settled}
        values={post.values}
        errors={post.errors}
      />
    )
  } else if (post?.choice && post.settled) {
    body = (
      <DetailsStep
        view={view}
        choice={post.choice}
        settled={post.settled}
        values={post.values}
        errors={post.errors}
      />
    )
  } else {
    const query = post ? queryOfChoice(post.choice, settings) : stepQuery(c, form.slug)
    body = await choosingStep(c, view, query, post?.errors?.[0]?.message)
  }
  return String(
    <section class="kanso-booking" id={id} aria-label={form.name}>
      {body}
    </section>,
  )
}
