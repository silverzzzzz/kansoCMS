import type { FormField, SubmissionValue, SubmissionValues } from '@kanso/shared'
import type { Context } from 'hono'
import type { AppEnv } from '../env.ts'
import type { BookingPostState } from '../forms/booking.ts'
import type { PublicForm } from '../forms/submit.ts'
import { turnstileConfig } from '../forms/turnstile.ts'
import type { SiteMessages } from '../i18n.ts'
import { type BookingPageContext, renderBookingForm } from './booking.tsx'

const FORM_PLACEHOLDER_PATTERN = /<div data-kanso-form="([a-z0-9-]+)"><\/div>/g
const CHECKBOX_TRUE_VALUES = new Set(['on', 'true', '1', 'yes'])
const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js'

export type FormState = {
  slug: string
  values?: SubmissionValues
  errors?: { path: string; message: string }[]
  success?: boolean
  /** A booking form's posted step (Phase 20). */
  booking?: BookingPostState
}

export function formSlugsIn(html: string): string[] {
  const slugs = new Set<string>()
  for (const match of html.matchAll(FORM_PLACEHOLDER_PATTERN)) {
    const slug = match[1]
    if (slug) slugs.add(slug)
  }
  return [...slugs]
}

function describedBy(field: FormField, error: string | undefined, id: string): string | undefined {
  const ids = []
  if (field.help) ids.push(`${id}-help`)
  if (error) ids.push(`${id}-error`)
  return ids.length > 0 ? ids.join(' ') : undefined
}

function fieldValue(values: SubmissionValues | undefined, field: FormField): SubmissionValue {
  const value = values?.[field.name]
  if (field.type === 'checkbox') return typeof value === 'boolean' ? value : false
  if (field.type === 'checkboxes') return Array.isArray(value) ? value : []
  return typeof value === 'string' ? value : ''
}

function Required({ field }: { field: FormField }) {
  return field.required ? <span aria-hidden="true"> *</span> : null
}

function FieldHelp({ field, id }: { field: FormField; id: string }) {
  return field.help ? (
    <p class="kanso-form__help" id={`${id}-help`}>
      {field.help}
    </p>
  ) : null
}

function FieldError({ error, id }: { error: string | undefined; id: string }) {
  return error ? (
    <p class="kanso-form__error" id={`${id}-error`}>
      {error}
    </p>
  ) : null
}

/** The visitor's fields of a form, with their values and errors. */
export function FormFields({
  form,
  values,
  errors,
  selectPlaceholder,
}: {
  form: PublicForm
  values: SubmissionValues | undefined
  errors: Map<string, string>
  selectPlaceholder: string
}) {
  return (
    <>
      {form.fieldsJson.map((field) => {
        const id = `kanso-${form.slug}-${field.name}`
        const error = errors.get(field.name)
        const ariaDescribedBy = describedBy(field, error, id)
        const value = fieldValue(values, field)

        if (field.type === 'checkbox') {
          return (
            <div class="kanso-form__field">
              <div class="kanso-form__checkbox">
                <input
                  type="checkbox"
                  name={field.name}
                  id={id}
                  value="on"
                  checked={value === true}
                  required={field.required}
                  aria-describedby={ariaDescribedBy}
                  aria-invalid={error ? 'true' : undefined}
                />
                <label for={id}>
                  {field.label}
                  {field.required && <span aria-hidden="true"> *</span>}
                </label>
              </div>
              <FieldHelp field={field} id={id} />
              <FieldError error={error} id={id} />
            </div>
          )
        }

        if (field.type === 'radio' || field.type === 'checkboxes') {
          // A group of choices: the legend names the question, each label one answer.
          const multiple = field.type === 'checkboxes'
          const chosen = Array.isArray(value) ? value : [String(value)]
          return (
            <fieldset
              class="kanso-form__field kanso-form__choices"
              aria-describedby={ariaDescribedBy}
              aria-invalid={error ? 'true' : undefined}
            >
              <legend>
                {field.label}
                <Required field={field} />
              </legend>
              {field.options.map((option, index) => (
                <div class="kanso-form__checkbox">
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    name={field.name}
                    id={`${id}-${index}`}
                    value={option.value}
                    checked={chosen.includes(option.value)}
                    required={!multiple && field.required}
                  />
                  <label for={`${id}-${index}`}>{option.label}</label>
                </div>
              ))}
              <FieldHelp field={field} id={id} />
              <FieldError error={error} id={id} />
            </fieldset>
          )
        }

        return (
          <div class="kanso-form__field">
            <label for={id}>
              {field.label}
              {field.required && <span aria-hidden="true"> *</span>}
            </label>
            {field.type === 'textarea' ? (
              <textarea
                name={field.name}
                id={id}
                rows={field.rows}
                maxlength={field.maxLength}
                placeholder={field.placeholder ?? undefined}
                required={field.required}
                aria-describedby={ariaDescribedBy}
                aria-invalid={error ? 'true' : undefined}
              >
                {String(value)}
              </textarea>
            ) : field.type === 'select' ? (
              <select
                name={field.name}
                id={id}
                required={field.required}
                aria-describedby={ariaDescribedBy}
                aria-invalid={error ? 'true' : undefined}
              >
                <option value="" selected={value === ''}>
                  {selectPlaceholder}
                </option>
                {field.options.map((option) => (
                  <option value={option.value} selected={value === option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : field.type === 'date' || field.type === 'number' ? (
              <input
                type={field.type}
                name={field.name}
                id={id}
                inputmode={
                  field.type === 'number' ? (field.integer ? 'numeric' : 'decimal') : undefined
                }
                min={field.type === 'number' ? (field.min ?? undefined) : undefined}
                max={field.type === 'number' ? (field.max ?? undefined) : undefined}
                step={field.type === 'number' ? (field.integer ? 1 : 'any') : undefined}
                placeholder={field.placeholder ?? undefined}
                required={field.required}
                value={String(value)}
                aria-describedby={ariaDescribedBy}
                aria-invalid={error ? 'true' : undefined}
              />
            ) : (
              <input
                type={field.type}
                name={field.name}
                id={id}
                maxlength={field.maxLength}
                placeholder={field.placeholder ?? undefined}
                required={field.required}
                value={String(value)}
                aria-describedby={ariaDescribedBy}
                aria-invalid={error ? 'true' : undefined}
              />
            )}
            <FieldHelp field={field} id={id} />
            <FieldError error={error} id={id} />
          </div>
        )
      })}
    </>
  )
}

/** A field only bots fill in; a submission with it filled is dropped quietly. */
export function Honeypot({ label }: { label: string }) {
  return (
    <div class="kanso-form__hp" aria-hidden="true">
      <label>
        {label}
        <input type="text" name="_hp" tabindex={-1} autocomplete="off" />
      </label>
    </div>
  )
}

/** Errors by field name, and the first one that belongs to no field. */
export function splitErrors(
  form: PublicForm,
  errors: { path: string; message: string }[] | undefined,
  genericError: string,
) {
  const fieldNames = new Set(form.fieldsJson.map((field) => field.name))
  const fieldErrors = new Map<string, string>()
  let formError: string | undefined
  for (const error of errors ?? []) {
    if (fieldNames.has(error.path)) {
      if (!fieldErrors.has(error.path)) fieldErrors.set(error.path, error.message)
    } else if (formError === undefined) {
      formError = error.message
    }
  }
  if (errors && errors.length === 0) formError = genericError
  return { fieldErrors, formError }
}

export function KansoForm({
  form,
  action,
  turnstileSiteKey,
  state,
  messages,
}: {
  form: PublicForm
  action: string
  turnstileSiteKey: string | null
  state?: FormState
  messages: SiteMessages['form']
}) {
  const currentState = state?.slug === form.slug ? state : undefined
  if (currentState?.success) {
    return (
      <div class="kanso-form kanso-form--success" role="status">
        <p>{form.successMessage || messages.successDefault}</p>
      </div>
    )
  }

  const { fieldErrors, formError } = splitErrors(form, currentState?.errors, messages.genericError)

  return (
    <form method="post" action={action} class="kanso-form">
      <input type="hidden" name="_form" value={form.slug} />
      <Honeypot label={messages.honeypotLabel} />
      {formError && (
        <p class="kanso-form__error" role="alert">
          {formError}
        </p>
      )}
      <FormFields
        form={form}
        values={currentState?.values}
        errors={fieldErrors}
        selectPlaceholder={messages.selectPlaceholder}
      />
      {form.turnstile && turnstileSiteKey && (
        <div class="cf-turnstile" data-sitekey={turnstileSiteKey}></div>
      )}
      <button type="submit">{messages.submit}</button>
    </form>
  )
}

export function expandForms(
  html: string,
  forms: Map<string, PublicForm>,
  options: {
    action: string
    turnstileSiteKey: string | null
    state?: FormState
    messages: SiteMessages['form']
    /** HTML already made for some forms (booking forms), by slug. */
    rendered?: Map<string, string>
  },
): string {
  const { rendered, ...formOptions } = options
  return html.replace(FORM_PLACEHOLDER_PATTERN, (_placeholder, slug: string) => {
    const made = rendered?.get(slug)
    if (made !== undefined) return made
    const form = forms.get(slug)
    return form ? String(<KansoForm form={form} {...formOptions} />) : ''
  })
}

export async function prepareForms(
  c: Context<AppEnv>,
  html: string,
  action: string,
  state: FormState | undefined,
  ctx: BookingPageContext,
): Promise<{ html: string; scripts: string[] }> {
  const slugs = formSlugsIn(html)
  if (slugs.length === 0) return { html, scripts: [] }

  const loaded = await Promise.all(slugs.map((slug) => c.var.kanso.forms.findBySlug(slug)))
  const forms = new Map<string, PublicForm>()
  for (const form of loaded) {
    if (form) forms.set(form.slug, form)
  }

  const config = loaded.some((form) => form?.turnstile) ? await turnstileConfig(c) : null
  const turnstileSiteKey = config?.siteKey ?? null
  const bookingForms = [...forms.values()].filter((form) => form.kind === 'booking')
  const rendered = new Map<string, string>()
  if (bookingForms.length > 0) {
    // Places change with every booking: a page with a booking form is never cached.
    c.header('cache-control', 'no-store')
    await Promise.all(
      bookingForms.map(async (form) => {
        const post = state?.slug === form.slug ? state.booking : undefined
        rendered.set(
          form.slug,
          await renderBookingForm(c, form, ctx, { action, turnstileSiteKey, post }),
        )
      }),
    )
  }
  return {
    html: expandForms(html, forms, {
      action,
      turnstileSiteKey,
      state,
      messages: ctx.messages.form,
      rendered,
    }),
    scripts: turnstileSiteKey ? [TURNSTILE_SCRIPT_URL] : [],
  }
}

export function draftValues(form: PublicForm, raw: Record<string, unknown>): SubmissionValues {
  return Object.fromEntries(
    form.fieldsJson.map((field) => {
      const value = raw[field.name]
      if (field.type === 'checkboxes') {
        const list = Array.isArray(value) ? value : value === undefined ? [] : [value]
        return [field.name, list.filter((item): item is string => typeof item === 'string')]
      }
      if (field.type === 'checkbox') {
        return [
          field.name,
          value === true ||
            (typeof value === 'string' && CHECKBOX_TRUE_VALUES.has(value.toLowerCase())),
        ]
      }
      return [field.name, typeof value === 'string' ? value : '']
    }),
  )
}
