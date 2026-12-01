import type { BookingDetail, FormField, SubmissionValue, SubmissionValues } from '@kanso/shared'

export type SubmissionCsvRow = {
  id: number
  createdAt: Date
  readAt: Date | null
  dataJson: SubmissionValues
}

const PHONE_LIKE_PATTERN = /^[0-9+()\-\s.]*$/
const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/

function protectFormula(value: string): string {
  if (FORMULA_PREFIX_PATTERN.test(value) && !PHONE_LIKE_PATTERN.test(value)) return `'${value}`
  return value
}

function csvCell(value: string): string {
  const protectedValue = protectFormula(value)
  const needsQuotes = /[",\r\n]/.test(protectedValue) || /^\s|\s$/.test(value)
  return needsQuotes ? `"${protectedValue.replaceAll('"', '""')}"` : protectedValue
}

/** UTF-8 with a BOM and CRLF, so spreadsheet programs open Japanese text as it is. */
function buildCsv(rows: string[][]): string {
  return `﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** Values as stored (option values, not labels); a list of ticked boxes is joined with `, `. */
function submissionValue(value: SubmissionValue | undefined): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) return value.join(', ')
  return value ?? ''
}

export function buildSubmissionsCsv(fields: FormField[], rows: SubmissionCsvRow[]): string {
  const header = ['id', 'createdAt', 'readAt', ...fields.map((field) => field.label)]
  return buildCsv([
    header,
    ...rows.map((row) => [
      String(row.id),
      row.createdAt.toISOString(),
      row.readAt?.toISOString() ?? '',
      ...fields.map((field) => submissionValue(row.dataJson[field.name])),
    ]),
  ])
}

/**
 * Bookings (Phase 20), one per row. With the fields of one form, each answer
 * has its own column; bookings of several forms share one `answers` column
 * (`label: value / label: value`), since their fields differ.
 */
export function buildBookingsCsv(rows: BookingDetail[], fields: FormField[] | null): string {
  const header = [
    'code',
    'status',
    'form',
    'startDate',
    'endDate',
    'startTime',
    'endTime',
    'staff',
    'event',
    'quantity',
    'createdAt',
    'cancelledAt',
    ...(fields ? fields.map((field) => field.label) : ['answers']),
  ]
  return buildCsv([
    header,
    ...rows.map((row) => [
      row.code,
      row.status,
      row.formName,
      row.startDate,
      row.endDate,
      row.startTime ?? '',
      row.endTime ?? '',
      row.staffName ?? '',
      row.eventTitle ?? '',
      String(row.quantity),
      row.createdAt,
      row.cancelledAt ?? '',
      ...(fields
        ? fields.map((field) => submissionValue(row.answers[field.name]))
        : [
            row.fields
              .map((field) => `${field.label}: ${submissionValue(row.answers[field.name])}`)
              .join(' / '),
          ]),
    ]),
  ])
}
