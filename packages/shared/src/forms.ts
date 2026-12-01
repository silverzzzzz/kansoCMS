import { z } from 'zod'
import { bookingSettingsSchema, FORM_KINDS } from './booking.ts'
import { isCalendarDate } from './dates.ts'
import { listQuerySchema } from './query.ts'
import { slugSchema } from './slug.ts'
import { redirectUrlSchema } from './urls.ts'

export const FORM_FIELD_TYPES = [
  'text',
  'email',
  'tel',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'checkboxes',
  'date',
  'number',
] as const
/** Fields answered by picking from a list of options. */
export const FORM_OPTION_FIELD_TYPES = ['select', 'radio', 'checkboxes'] as const
export const FORM_FIELDS_MAX = 30
export const FORM_FIELD_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/

const baseFieldShape = {
  name: z.string().regex(FORM_FIELD_NAME_PATTERN),
  label: z.string().trim().min(1).max(100),
  required: z.boolean().default(false),
  placeholder: z.string().trim().max(200).nullable().default(null),
  help: z.string().trim().max(300).nullable().default(null),
}

const shortTextFieldShape = {
  ...baseFieldShape,
  maxLength: z.number().int().min(1).max(500).default(200),
}

const selectOptionSchema = z.object({
  value: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(100),
})

const optionsSchema = z
  .array(selectOptionSchema)
  .min(1)
  .max(50)
  .refine((options) => new Set(options.map((option) => option.value)).size === options.length, {
    message: 'Option values must be unique',
  })

export const formFieldSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), ...shortTextFieldShape }),
  z.object({ type: z.literal('email'), ...shortTextFieldShape }),
  z.object({ type: z.literal('tel'), ...shortTextFieldShape }),
  z.object({
    type: z.literal('textarea'),
    ...baseFieldShape,
    maxLength: z.number().int().min(1).max(10000).default(2000),
    rows: z.number().int().min(2).max(20).default(5),
  }),
  z.object({ type: z.literal('select'), ...baseFieldShape, options: optionsSchema }),
  /** One of the options, shown as radio buttons. */
  z.object({ type: z.literal('radio'), ...baseFieldShape, options: optionsSchema }),
  /** A single yes/no box (consent and the like). */
  z.object({ type: z.literal('checkbox'), ...baseFieldShape }),
  /** Any number of the options; `required` means at least one. */
  z.object({ type: z.literal('checkboxes'), ...baseFieldShape, options: optionsSchema }),
  /** A day, `YYYY-MM-DD`. */
  z.object({ type: z.literal('date'), ...baseFieldShape }),
  z.object({
    type: z.literal('number'),
    ...baseFieldShape,
    min: z.number().finite().nullable().default(null),
    max: z.number().finite().nullable().default(null),
    /** Whole numbers only. */
    integer: z.boolean().default(true),
  }),
])

export const formFieldListSchema = z
  .array(formFieldSchema)
  .min(1)
  .max(FORM_FIELDS_MAX)
  .refine((fields) => new Set(fields.map((field) => field.name)).size === fields.length, {
    message: 'Field names must be unique',
  })
  .superRefine((fields, ctx) => {
    fields.forEach((field, index) => {
      if (
        field.type === 'number' &&
        field.min !== null &&
        field.max !== null &&
        field.min > field.max
      ) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'max'],
          message: 'The maximum must not be below the minimum',
        })
      }
    })
  })

export const notifyToSchema = z
  .string()
  .max(1000)
  .transform((value, ctx) => {
    const addresses = value
      .split(/[\s,]+/)
      .map((address) => address.trim())
      .filter(Boolean)

    if (addresses.length > 10) {
      ctx.addIssue({ code: 'custom', message: 'Use no more than 10 email addresses' })
      return z.NEVER
    }
    for (const address of addresses) {
      if (!z.email().safeParse(address).success) {
        ctx.addIssue({ code: 'custom', message: `Invalid email address: ${address}` })
      }
    }
    if (ctx.issues.length > 0) return z.NEVER
    return addresses.join(',')
  })

/**
 * A submitted value as words: option labels instead of option values, lists
 * joined. `yes`/`no` name the two states of a single checkbox.
 */
export function submissionValueText(
  field: FormField,
  value: SubmissionValue | undefined,
  words: { yes: string; no: string; separator: string },
): string {
  const label = (option: string) =>
    'options' in field
      ? (field.options.find((item) => item.value === option)?.label ?? option)
      : option
  if (typeof value === 'boolean') return value ? words.yes : words.no
  if (Array.isArray(value)) return value.map(label).join(words.separator)
  if (value === undefined) return ''
  return 'options' in field ? label(value) : value
}

export function notifyToAddresses(value: string): string[] {
  return value
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean)
}

export { redirectUrlSchema }

// Defaults live only on the create schema: in zod 4, `.partial()` keeps applying
// `.default()`, which would turn every PATCH into a reset of the omitted fields.
export const formFieldsSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(1).max(120),
  fields: formFieldListSchema,
  notifyTo: notifyToSchema,
  successMessage: z.string().trim().max(1000),
  redirectUrl: redirectUrlSchema.nullable(),
  turnstile: z.boolean(),
  /** `booking` forms take a reservation (Phase 20); `booking` holds its settings. */
  kind: z.enum(FORM_KINDS),
  booking: bookingSettingsSchema.nullable(),
})

export const createFormSchema = formFieldsSchema.extend({
  notifyTo: formFieldsSchema.shape.notifyTo.default(''),
  successMessage: formFieldsSchema.shape.successMessage.default(''),
  redirectUrl: formFieldsSchema.shape.redirectUrl.default(null),
  turnstile: formFieldsSchema.shape.turnstile.default(false),
  // Optional rather than defaulted, so existing callers need not name them; the service fills them in.
  kind: formFieldsSchema.shape.kind.optional(),
  booking: formFieldsSchema.shape.booking.optional(),
})
export const updateFormSchema = formFieldsSchema.partial()

export type FormField = z.infer<typeof formFieldSchema>
export type CreateFormInput = z.infer<typeof createFormSchema>
export type UpdateFormInput = z.infer<typeof updateFormSchema>

/** A checkbox is a boolean, a group of checkboxes a list of option values, the rest text. */
export type SubmissionValue = string | boolean | string[]
export type SubmissionValues = Record<string, SubmissionValue>
export type SubmissionMeta = {
  ip: string | null
  userAgent: string | null
  referrer: string | null
  country: string | null
}

export type SubmissionMessages = {
  required: string
  maxLength: (n: number) => string
  email: string
  tel: string
  select: string
  date: string
  number: string
  integer: string
  min: (n: number) => string
  max: (n: number) => string
}

export const DEFAULT_SUBMISSION_MESSAGES: SubmissionMessages = {
  required: 'This field is required',
  maxLength: (n) => `Use at most ${n} characters`,
  email: 'Invalid email address',
  tel: 'Invalid telephone number',
  select: 'Select a valid option',
  date: 'Enter a date',
  number: 'Enter a number',
  integer: 'Enter a whole number',
  min: (n) => `Enter ${n} or more`,
  max: (n) => `Enter ${n} or less`,
}

const TELEPHONE_PATTERN = /^[0-9+()\-\s]{3,40}$/
const CHECKBOX_TRUE_VALUES = new Set(['on', 'true', '1', 'yes'])

function stringInput(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function textValueSchema(required: boolean, maxLength: number, messages: SubmissionMessages) {
  let schema = z.string().trim().max(maxLength, messages.maxLength(maxLength))
  if (required) schema = schema.min(1, messages.required)
  return z.preprocess(stringInput, schema)
}

function emailValueSchema(required: boolean, maxLength: number, messages: SubmissionMessages) {
  let schema = z.string().trim().max(maxLength, messages.maxLength(maxLength))
  if (required) schema = schema.min(1, messages.required)
  return z.preprocess(
    stringInput,
    schema.refine((value) => value === '' || z.email().safeParse(value).success, {
      message: messages.email,
    }),
  )
}

function telephoneValueSchema(required: boolean, maxLength: number, messages: SubmissionMessages) {
  let schema = z.string().trim().max(maxLength, messages.maxLength(maxLength))
  if (required) schema = schema.min(1, messages.required)
  return z.preprocess(
    stringInput,
    schema.refine((value) => value === '' || TELEPHONE_PATTERN.test(value), {
      message: messages.tel,
    }),
  )
}

function selectValueSchema(
  field: Extract<FormField, { type: 'select' | 'radio' }>,
  messages: SubmissionMessages,
) {
  const allowed = new Set(field.options.map((option) => option.value))
  return z.preprocess(
    stringInput,
    z.string().refine((value) => allowed.has(value) || (!field.required && value === ''), {
      message: messages.select,
    }),
  )
}

/** Several boxes with the same name arrive as an array, one as a string, none as nothing. */
function checkboxesValueSchema(
  field: Extract<FormField, { type: 'checkboxes' }>,
  messages: SubmissionMessages,
) {
  const order = field.options.map((option) => option.value)
  return (
    z
      .preprocess(
        (value) =>
          (Array.isArray(value)
            ? value
            : value === undefined || value === ''
              ? []
              : [value]
          ).filter((item): item is string => typeof item === 'string' && item !== ''),
        z.array(z.string()),
      )
      .refine((values) => values.every((value) => order.includes(value)), {
        message: messages.select,
      })
      .refine((values) => !field.required || values.length > 0, { message: messages.required })
      // The options' order, once each: what the visitor ticked, not how the browser sent it.
      .transform((values) => order.filter((value) => values.includes(value)))
  )
}

function dateValueSchema(required: boolean, messages: SubmissionMessages) {
  return z.preprocess(
    stringInput,
    z
      .string()
      .trim()
      .refine((value) => value !== '' || !required, { message: messages.required })
      .refine((value) => value === '' || isCalendarDate(value), { message: messages.date }),
  )
}

function numberValueSchema(
  field: Extract<FormField, { type: 'number' }>,
  messages: SubmissionMessages,
) {
  return z.preprocess(
    stringInput,
    z
      .string()
      .trim()
      .superRefine((value, ctx) => {
        if (value === '') {
          if (field.required) ctx.addIssue({ code: 'custom', message: messages.required })
          return
        }
        const number = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN
        if (!Number.isFinite(number)) {
          ctx.addIssue({ code: 'custom', message: messages.number })
          return
        }
        if (field.integer && !Number.isInteger(number)) {
          ctx.addIssue({ code: 'custom', message: messages.integer })
        }
        if (field.min !== null && number < field.min) {
          ctx.addIssue({ code: 'custom', message: messages.min(field.min) })
        }
        if (field.max !== null && number > field.max) {
          ctx.addIssue({ code: 'custom', message: messages.max(field.max) })
        }
      }),
  )
}

function checkboxValueSchema(required: boolean, messages: SubmissionMessages) {
  return z
    .preprocess(
      (value) =>
        value === true ||
        (typeof value === 'string' && CHECKBOX_TRUE_VALUES.has(value.toLowerCase())),
      z.boolean(),
    )
    .refine((value) => !required || value, { message: messages.required })
}

export function submissionSchemaFor(
  fields: FormField[],
  messages: SubmissionMessages = DEFAULT_SUBMISSION_MESSAGES,
): z.ZodType<SubmissionValues, Record<string, unknown>> {
  const shape: Record<string, z.ZodType<SubmissionValue, unknown>> = {}
  for (const field of fields) {
    switch (field.type) {
      case 'text':
      case 'textarea':
        shape[field.name] = textValueSchema(field.required, field.maxLength, messages)
        break
      case 'email':
        shape[field.name] = emailValueSchema(field.required, field.maxLength, messages)
        break
      case 'tel':
        shape[field.name] = telephoneValueSchema(field.required, field.maxLength, messages)
        break
      case 'select':
      case 'radio':
        shape[field.name] = selectValueSchema(field, messages)
        break
      case 'checkbox':
        shape[field.name] = checkboxValueSchema(field.required, messages)
        break
      case 'checkboxes':
        shape[field.name] = checkboxesValueSchema(field, messages)
        break
      case 'date':
        shape[field.name] = dateValueSchema(field.required, messages)
        break
      case 'number':
        shape[field.name] = numberValueSchema(field, messages)
        break
    }
  }
  return z.object(shape)
}

export const submissionListQuerySchema = listQuerySchema
  .pick({ page: true, perPage: true })
  .extend({ unread: z.enum(['true', 'false']).optional() })
