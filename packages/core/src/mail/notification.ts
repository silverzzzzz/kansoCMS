import {
  type BookingDetail,
  daysBetween,
  type FormField,
  type SubmissionValues,
  submissionValueText,
  weekdayOf,
} from '@kanso/shared'

export type SubmissionNotificationInput = {
  form: { name: string; fields: FormField[] }
  values: SubmissionValues
  submissionId: number
  siteTitle: string
  adminUrl: string
}

export type SubmissionNotification = {
  subject: string
  text: string
  html: string
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Option labels rather than values: the mail is read by people. */
function displayValue(field: FormField, values: SubmissionValues): string {
  return submissionValueText(field, values[field.name], { yes: 'Yes', no: 'No', separator: ', ' })
}

export function buildSubmissionNotification({
  form,
  values,
  submissionId,
  siteTitle,
  adminUrl,
}: SubmissionNotificationInput): SubmissionNotification {
  const subject = `[${siteTitle}] ${form.name}`
  const text = [
    ...form.fields.map((field) => `${field.label}: ${displayValue(field, values)}`),
    '',
    `Submission #${submissionId}`,
    adminUrl,
  ].join('\n')
  const rows = form.fields
    .map((field) => {
      const value = escapeHtml(displayValue(field, values)).replace(/\r\n|\r|\n/g, '<br>')
      return `<tr><th scope="row">${escapeHtml(field.label)}</th><td>${value}</td></tr>`
    })
    .join('')
  const html = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>[${escapeHtml(siteTitle)}] ${escapeHtml(form.name)}</title>`,
    '</head>',
    '<body>',
    `<h1>${escapeHtml(form.name)}</h1>`,
    `<table>${rows}</table>`,
    `<p>Submission #${submissionId}</p>`,
    `<p><a href="${escapeHtml(adminUrl)}">${escapeHtml(adminUrl)}</a></p>`,
    '</body>',
    '</html>',
  ].join('')

  return { subject, text, html }
}

// --- Bookings (Phase 20 T123) ---------------------------------------------------

export type BookingNotificationInput = {
  /** `booked`: a visitor booked; `cancelled`: a visitor cancelled through the link. */
  event: 'booked' | 'cancelled'
  booking: BookingDetail
  siteTitle: string
  adminUrl: string
}

const WEEKDAY_KANJI = {
  sun: '日',
  mon: '月',
  tue: '火',
  wed: '水',
  thu: '木',
  fri: '金',
  sat: '土',
}
const STATUS_WORDS = { pending: '確認待ち', confirmed: '確定', cancelled: '取り消し' } as const

/** `12月7日(月)` */
function day(date: string): string {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日(${WEEKDAY_KANJI[weekdayOf(date)]})`
}

/** When, as the admin shows it: `12月7日(月) 10:00–11:00`, or a stay with its length. */
function bookingWhen(booking: BookingDetail): string {
  if (booking.startTime) {
    return `${day(booking.startDate)} ${booking.startTime}${booking.endTime ? `–${booking.endTime}` : ''}`
  }
  if (booking.endDate === booking.startDate) return day(booking.startDate)
  const length = daysBetween(booking.startDate, booking.endDate) + 1
  return `${day(booking.startDate)}〜${day(booking.endDate)} (${length} 日間)`
}

/**
 * The shop's mail about a booking, in Japanese like the admin it links to:
 * what happened, when, with whom, how many, and the visitor's answers.
 */
export function buildBookingNotification({
  event,
  booking,
  siteTitle,
  adminUrl,
}: BookingNotificationInput): SubmissionNotification {
  const when = bookingWhen(booking)
  const headline =
    event === 'cancelled'
      ? 'お客さんが予約を取り消しました。'
      : booking.status === 'pending'
        ? '予約の申し込みがありました。管理画面で確定してください。'
        : '予約が入りました。'
  const label =
    event === 'cancelled'
      ? '予約の取り消し'
      : booking.status === 'pending'
        ? '予約 (確認待ち)'
        : '予約'
  const subject = `[${siteTitle}] ${label}: ${booking.formName} ${when}`
  const facts: [string, string][] = [
    ['予約番号', booking.code],
    ['状態', STATUS_WORDS[booking.status]],
    ['日時', when],
    ...(booking.staffName ? ([['担当者', booking.staffName]] as [string, string][]) : []),
    ...(booking.eventTitle ? ([['予定', booking.eventTitle]] as [string, string][]) : []),
    ['数', String(booking.quantity)],
  ]
  const answers: [string, string][] = booking.fields.map((field) => [
    field.label,
    submissionValueText(field, booking.answers[field.name], {
      yes: 'はい',
      no: 'いいえ',
      separator: '、',
    }),
  ])
  const text = [
    headline,
    '',
    ...facts.map(([term, value]) => `${term}: ${value}`),
    '',
    ...answers.map(([term, value]) => `${term}: ${value}`),
    '',
    adminUrl,
  ].join('\n')
  const rows = (pairs: [string, string][]) =>
    pairs
      .map(
        ([term, value]) =>
          `<tr><th scope="row">${escapeHtml(term)}</th><td>${escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>')}</td></tr>`,
      )
      .join('')
  const html = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(subject)}</title>`,
    '</head>',
    '<body>',
    `<h1>${escapeHtml(booking.formName)}</h1>`,
    `<p>${escapeHtml(headline)}</p>`,
    `<table>${rows(facts)}</table>`,
    `<table>${rows(answers)}</table>`,
    `<p><a href="${escapeHtml(adminUrl)}">${escapeHtml(adminUrl)}</a></p>`,
    '</body>',
    '</html>',
  ].join('')
  return { subject, text, html }
}
