import { describe, expect, it } from 'vitest'
import {
  createFormSchema,
  type FormField,
  formFieldListSchema,
  formFieldSchema,
  notifyToAddresses,
  notifyToSchema,
  redirectUrlSchema,
  type SubmissionMessages,
  submissionSchemaFor,
  submissionValueText,
  updateFormSchema,
} from './forms.ts'

const fields: FormField[] = formFieldListSchema.parse([
  { type: 'text', name: 'name', label: 'Name', required: true, maxLength: 10 },
  { type: 'email', name: 'email', label: 'Email' },
  {
    type: 'select',
    name: 'topic',
    label: 'Topic',
    options: [
      { value: 'support', label: 'Support' },
      { value: 'sales', label: 'Sales' },
    ],
  },
  { type: 'checkbox', name: 'consent', label: 'I agree', required: true },
  { type: 'textarea', name: 'message', label: 'Message', maxLength: 20 },
])

describe('form field schemas', () => {
  it('rejects an unknown field type', () => {
    expect(formFieldSchema.safeParse({ type: 'color', name: 'tone', label: 'Tone' }).success).toBe(
      false,
    )
  })

  it('rejects duplicate field names and duplicate select values', () => {
    expect(
      formFieldListSchema.safeParse([
        { type: 'text', name: 'same', label: 'First' },
        { type: 'email', name: 'same', label: 'Second' },
      ]).success,
    ).toBe(false)
    expect(
      formFieldSchema.safeParse({
        type: 'select',
        name: 'topic',
        label: 'Topic',
        options: [
          { value: 'same', label: 'First' },
          { value: 'same', label: 'Second' },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('createFormSchema / updateFormSchema', () => {
  it('fills defaults on create only', () => {
    const created = createFormSchema.parse({ slug: 'contact', name: 'Contact', fields })
    expect(created).toMatchObject({
      notifyTo: '',
      successMessage: '',
      redirectUrl: null,
      turnstile: false,
    })
    // A PATCH with only `name` must not reset the other columns.
    expect(updateFormSchema.parse({ name: 'Renamed' })).toEqual({ name: 'Renamed' })
  })
})

describe('notifyToSchema', () => {
  it('normalizes comma and whitespace separated addresses', () => {
    expect(notifyToSchema.parse(' one@example.com,\n two@example.com  three@example.com ')).toBe(
      'one@example.com,two@example.com,three@example.com',
    )
  })

  it('rejects invalid addresses and more than ten recipients', () => {
    expect(notifyToSchema.safeParse('valid@example.com invalid').success).toBe(false)
    expect(
      notifyToSchema.safeParse(
        Array.from({ length: 11 }, (_, index) => `user${index}@example.com`).join(','),
      ).success,
    ).toBe(false)
  })

  it('splits a normalized recipient string and drops blanks', () => {
    expect(notifyToAddresses(' one@example.com, ,two@example.com,')).toEqual([
      'one@example.com',
      'two@example.com',
    ])
  })
})

describe('redirectUrlSchema', () => {
  it.each(['/thanks', '/nested/thanks?sent=1', 'https://example.com/thanks', 'http://example.com'])(
    'accepts %s',
    (value) => expect(redirectUrlSchema.safeParse(value).success).toBe(true),
  )

  it.each(['//example.com', 'javascript:alert(1)', 'thanks', 'ftp://example.com'])(
    'rejects %s',
    (value) => expect(redirectUrlSchema.safeParse(value).success).toBe(false),
  )
})

describe('submissionSchemaFor', () => {
  const schema = submissionSchemaFor(fields)

  it('converts valid values and strips unknown keys', () => {
    expect(
      schema.parse({
        name: '  Alice  ',
        email: '',
        topic: 'support',
        consent: 'on',
        message: 42,
        unknown: 'discarded',
      }),
    ).toEqual({ name: 'Alice', email: '', topic: 'support', consent: true, message: '' })
  })

  it('treats omitted optional strings and an unchecked optional checkbox as empty values', () => {
    const optionalCheckbox = formFieldListSchema.parse([
      { type: 'text', name: 'nickname', label: 'Nickname' },
      { type: 'checkbox', name: 'updates', label: 'Send updates' },
    ])
    expect(submissionSchemaFor(optionalCheckbox).parse({})).toEqual({
      nickname: '',
      updates: false,
    })
  })

  it('reports required field errors at the field name', () => {
    const result = schema.safeParse({ topic: '', consent: 'no' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join('.'))).toEqual(
        expect.arrayContaining(['name', 'consent']),
      )
      expect(result.error.issues.find((issue) => issue.path[0] === 'name')?.message).toBe(
        'This field is required',
      )
    }
  })

  it('rejects invalid email, select and overlong values', () => {
    const result = schema.safeParse({
      name: 'A name that is too long',
      email: 'not-an-email',
      topic: 'unknown',
      consent: true,
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.find((issue) => issue.path[0] === 'name')?.message).toBe(
        'Use at most 10 characters',
      )
    }
  })

  it('uses custom submission messages for validation issues', () => {
    const messages: SubmissionMessages = {
      required: 'required-custom',
      maxLength: (n) => `max-${n}`,
      email: 'email-custom',
      tel: 'tel-custom',
      select: 'select-custom',
      date: 'date-custom',
      number: 'number-custom',
      integer: 'integer-custom',
      min: (n) => `min-${n}`,
      max: (n) => `max-value-${n}`,
    }
    const customFields = formFieldListSchema.parse([
      { type: 'text', name: 'required_text', label: 'Required', required: true, maxLength: 5 },
      { type: 'text', name: 'short_text', label: 'Short', maxLength: 3 },
      { type: 'email', name: 'email', label: 'Email' },
      { type: 'tel', name: 'tel', label: 'Telephone' },
      {
        type: 'select',
        name: 'choice',
        label: 'Choice',
        options: [{ value: 'valid', label: 'Valid' }],
      },
    ])
    const result = submissionSchemaFor(customFields, messages).safeParse({
      required_text: '',
      short_text: 'long',
      email: 'invalid',
      tel: 'invalid',
      choice: 'invalid',
    })

    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toEqual([
        'required-custom',
        'max-3',
        'email-custom',
        'tel-custom',
        'select-custom',
      ])
    }
  })

  it.each([true, 'on', 'true', '1', 'yes', 'YES'])(
    'converts checkbox truthy value %s',
    (consent) => {
      expect(schema.parse({ name: 'Alice', email: '', topic: '', consent }).consent).toBe(true)
    },
  )
})

describe('radio, checkboxes, date and number fields', () => {
  const options = [
    { value: 'a', label: 'エー' },
    { value: 'b', label: 'ビー' },
    { value: 'c', label: 'シー' },
  ]
  const fields = formFieldListSchema.parse([
    { type: 'radio', name: 'plan', label: 'プラン', required: true, options },
    { type: 'checkboxes', name: 'topics', label: '関心', options },
    { type: 'checkboxes', name: 'must', label: '必須の選択', required: true, options },
    { type: 'date', name: 'day', label: '希望日' },
    { type: 'number', name: 'people', label: '人数', min: 1, max: 8 },
    { type: 'number', name: 'ratio', label: '割合', integer: false },
  ])
  const schema = submissionSchemaFor(fields)
  const valid = { plan: 'a', must: 'b', day: '2026-12-24', people: '2', ratio: '0.5' }

  it('reads valid answers, with the ticked options in their own order', () => {
    expect(schema.parse({ ...valid, topics: ['c', 'a', 'a'] })).toEqual({
      plan: 'a',
      topics: ['a', 'c'],
      must: ['b'],
      day: '2026-12-24',
      people: '2',
      ratio: '0.5',
    })
    expect(schema.parse(valid).topics).toEqual([])
  })

  it('names what is wrong with each kind', () => {
    const result = schema.safeParse({
      plan: 'z',
      topics: ['a', 'z'],
      must: [],
      day: '2026-02-30',
      people: '9',
      ratio: '1e3',
    })
    expect(result.success).toBe(false)
    if (result.success) return
    const messages = Object.fromEntries(
      result.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
    )
    expect(messages).toEqual({
      plan: 'Select a valid option',
      topics: 'Select a valid option',
      must: 'This field is required',
      day: 'Enter a date',
      people: 'Enter 8 or less',
      ratio: 'Enter a number',
    })
    const whole = schema.safeParse({ ...valid, people: '2.5' })
    expect(whole.success ? '' : whole.error.issues[0]?.message).toBe('Enter a whole number')
    const low = schema.safeParse({ ...valid, people: '0' })
    expect(low.success ? '' : low.error.issues[0]?.message).toBe('Enter 1 or more')
  })

  it('keeps empty optional answers empty', () => {
    const optional = submissionSchemaFor(
      formFieldListSchema.parse([
        { type: 'radio', name: 'plan', label: 'プラン', options },
        { type: 'date', name: 'day', label: '希望日' },
        { type: 'number', name: 'people', label: '人数' },
      ]),
    )
    expect(optional.parse({})).toEqual({ plan: '', day: '', people: '' })
  })

  it('rejects a minimum above the maximum', () => {
    expect(
      formFieldListSchema.safeParse([{ type: 'number', name: 'n', label: 'N', min: 5, max: 1 }])
        .success,
    ).toBe(false)
  })

  it('shows option labels and lists as words', () => {
    const words = { yes: 'はい', no: 'いいえ', separator: '、' }
    const [plan, topics] = fields
    if (!plan || !topics) throw new Error('fields missing')
    expect(submissionValueText(plan, 'b', words)).toBe('ビー')
    expect(submissionValueText(topics, ['a', 'c'], words)).toBe('エー、シー')
    expect(submissionValueText(topics, [], words)).toBe('')
    expect(submissionValueText(plan, 'gone', words)).toBe('gone')
  })
})
