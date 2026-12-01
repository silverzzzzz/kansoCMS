import {
  type CreateFormInput,
  FORM_FIELD_NAME_PATTERN,
  FORM_FIELD_TYPES,
  FORM_FIELDS_MAX,
  type FormField,
  SLUG_PATTERN,
  slugify,
} from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fieldErrors } from '../../api/errors.ts'
import { calendarSettingsQuery, type FormItem } from '../../api/queries.ts'
import {
  changeFieldType,
  draftFromForm,
  emptyDraft,
  type FormDraft,
  moveField,
  newField,
  validateFormDraft,
} from '../../lib/form-builder.ts'
import { SaveBar } from '../editing/SaveBar.tsx'
import { useEditorSave } from '../editing/useEditorSave.ts'
import { MoreActions } from '../MoreActions.tsx'
import { Alert, Button, Field, inputClass } from '../ui.tsx'
import { BookingSettingsPanel } from './BookingSettingsPanel.tsx'

type FormFieldType = (typeof FORM_FIELD_TYPES)[number]

const fieldTypeLabels: Record<FormFieldType, string> = {
  text: 'テキスト',
  email: 'メールアドレス',
  tel: '電話番号',
  textarea: '複数行テキスト',
  select: 'プルダウン (1 つ選ぶ)',
  radio: 'ラジオボタン (1 つ選ぶ)',
  checkbox: 'チェックボックス (同意など 1 つ)',
  checkboxes: 'チェックボックス (いくつでも選ぶ)',
  date: '日付',
  number: '数字',
}

type OptionField = Extract<FormField, { options: unknown }>

function hasOptions(field: FormField): field is OptionField {
  return 'options' in field
}

/** Fields whose control shows a placeholder. */
function usesPlaceholder(field: FormField): boolean {
  return ['text', 'email', 'tel', 'textarea', 'number'].includes(field.type)
}

function nextOptionValue(field: OptionField): string {
  const values = new Set(field.options.map((option) => option.value))
  let index = 1
  while (values.has(`option_${index}`)) index += 1
  return `option_${index}`
}

/** Keep each card's open state with its field when the field moves. */
function moveOpen(open: boolean[], index: number, delta: number): boolean[] {
  const next = [...open]
  const destination = index + delta
  if (destination < 0 || destination >= next.length) return open
  ;[next[index], next[destination]] = [next[destination] ?? true, next[index] ?? true]
  return next
}

export function FormEditor({
  initial,
  turnstileAvailable,
  initialSaved = false,
  onSubmit,
}: {
  initial?: FormItem
  turnstileAvailable: boolean
  initialSaved?: boolean
  onSubmit: (input: CreateFormInput) => Promise<void | (() => Promise<void>)>
}) {
  const [draft, setDraft] = useState<FormDraft>(() => {
    const value = initial ? draftFromForm(initial) : emptyDraft()
    return turnstileAvailable ? value : { ...value, turnstile: false }
  })
  // Which field cards are open: short forms start open, longer ones folded; new fields open.
  const [open, setOpen] = useState<boolean[]>(() =>
    draft.fields.map(() => draft.fields.length <= 3),
  )
  const isOpen = (index: number) => open[index] ?? true
  const [slugEdited, setSlugEdited] = useState(Boolean(initial))
  const [clientErrors, setClientErrors] = useState<Record<string, string> | null>(null)
  const save = useEditorSave({
    value: draft,
    isNew: !initial,
    initialSaved,
    onSave: async (snapshot) => {
      const result = validateFormDraft(snapshot)
      if (!result.ok) {
        setClientErrors(result.errors)
        throw new Error('入力内容を確認してください。')
      }
      setClientErrors(null)
      return onSubmit(result.data)
    },
  })
  const errors = clientErrors ?? fieldErrors(save.error)
  const bookingErrors = Object.fromEntries(
    Object.entries(errors)
      .filter(([path]) => path.startsWith('booking.'))
      .map(([path, message]) => [path.slice('booking.'.length), message]),
  )
  // Bookings come with the calendar: its hours are what slots are made from.
  const calendarEnabled = useQuery(calendarSettingsQuery).data?.enabled ?? false
  const showKinds = calendarEnabled || draft.kind === 'booking'
  const isBooking = draft.kind === 'booking'

  const change = <K extends keyof FormDraft>(key: K, value: FormDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const updateField = (index: number, transform: (field: FormField) => FormField) =>
    setDraft((current) => ({
      ...current,
      fields: current.fields.map((field, fieldIndex) =>
        fieldIndex === index ? transform(field) : field,
      ),
    }))

  return (
    <form
      ref={save.formRef}
      className="mt-6 space-y-6"
      onSubmit={(event) => {
        event.preventDefault()
        void save.submit()
      }}
    >
      <SaveBar save={save} error={clientErrors ? '入力内容を確認してください。' : undefined} />
      <fieldset disabled={!initial && save.pending} className="min-w-0 space-y-8">
        <section>
          <h2 className="text-lg font-semibold">基本設定</h2>
          <div className="mt-4 grid gap-5 border border-neutral-200 bg-white p-5 sm:grid-cols-2">
            {showKinds && (
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-medium text-neutral-800">フォームの種類</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      {
                        value: 'contact',
                        label: 'お問い合わせ',
                        hint: '入力した内容を送ってもらいます。',
                      },
                      {
                        value: 'booking',
                        label: '予約',
                        hint: '空いている日時を選んでから、入力した内容を送ってもらいます。',
                      },
                    ] as const
                  ).map((kind) => (
                    <label
                      key={kind.value}
                      className="flex cursor-pointer items-start gap-2 border border-neutral-300 bg-white p-3 text-sm has-[:checked]:border-neutral-950"
                    >
                      <input
                        type="radio"
                        name="formKind"
                        className="mt-0.5"
                        checked={draft.kind === kind.value}
                        onChange={() => change('kind', kind.value)}
                      />
                      <span>
                        <span className="block font-medium">{kind.label}</span>
                        <span className="block text-xs leading-5 text-neutral-600">
                          {kind.hint}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <Field label="名前" error={errors.name}>
              <input
                className={inputClass}
                value={draft.name}
                required
                onChange={(event) => {
                  const name = event.target.value
                  setDraft((current) => ({
                    ...current,
                    name,
                    slug: slugEdited ? current.slug : slugify(name),
                  }))
                }}
              />
            </Field>
            <Field
              label="スラッグ"
              error={errors.slug}
              hint="半角英小文字・数字・ハイフンを使います。日本語の名前は手動で入力してください。"
            >
              <input
                className={inputClass}
                value={draft.slug}
                required
                pattern={SLUG_PATTERN.source}
                onChange={(event) => {
                  setSlugEdited(true)
                  change('slug', event.target.value)
                }}
              />
            </Field>
            <Field
              label="完了メッセージ"
              error={errors.successMessage}
              hint={
                draft.kind === 'booking'
                  ? '予約のあとに開く予約のページで、予約の内容の上に表示します。'
                  : undefined
              }
            >
              <textarea
                className={inputClass}
                rows={4}
                value={draft.successMessage}
                onChange={(event) => change('successMessage', event.target.value)}
              />
            </Field>
            {draft.kind !== 'booking' && (
              // A booking always ends on its own page, which shows the booking number.
              <Field
                label="リダイレクト URL"
                error={errors.redirectUrl}
                hint="空なら同じページに完了メッセージを表示します。"
              >
                <input
                  className={inputClass}
                  value={draft.redirectUrl}
                  placeholder="/thanks または https://…"
                  onChange={(event) => change('redirectUrl', event.target.value)}
                />
              </Field>
            )}
            <div className="sm:col-span-2">
              <Field
                label="通知先"
                error={errors.notifyTo}
                hint="カンマまたは改行区切り、最大 10 件。空なら設定の既定宛先を使います。"
              >
                <textarea
                  className={inputClass}
                  rows={3}
                  value={draft.notifyTo}
                  onChange={(event) => change('notifyTo', event.target.value)}
                />
              </Field>
            </div>
            <label className="flex items-start gap-2 text-sm font-medium text-neutral-800 sm:col-span-2">
              <input
                type="checkbox"
                checked={turnstileAvailable && draft.turnstile}
                disabled={!turnstileAvailable}
                onChange={(event) => change('turnstile', event.target.checked)}
              />
              <span>
                Turnstile を有効にする
                {!turnstileAvailable && (
                  <span className="mt-1 block text-xs font-normal leading-5 text-neutral-500">
                    「設定」→「フォーム」でサイトキーを登録し、サーバーに秘密鍵
                    (TURNSTILE_SECRET_KEY) を設定すると使えます
                  </span>
                )}
              </span>
            </label>
          </div>
        </section>

        {isBooking && (
          <section>
            <h2 className="text-lg font-semibold">予約の設定</h2>
            <p className="mt-1 text-sm text-neutral-600">
              {
                '営業時間は「設定 → カレンダー」、休業日と特別な営業時間は「カレンダー」で登録したものを使います。'
              }
              {!calendarEnabled && ' カレンダーがオフのあいだは予約を受け付けません。'}
            </p>
            <BookingSettingsPanel
              value={draft.booking}
              errors={bookingErrors}
              onChange={(booking) => change('booking', booking)}
            />
          </section>
        )}

        <section>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">フィールド</h2>
              <p className="mt-1 text-sm text-neutral-600">
                {isBooking
                  ? 'お客さんに入力してもらう項目を、表示する順番に並べます。日時・人数・担当者は予約の画面で選んでもらうので、ここには要りません。'
                  : '表示する順番に並べます。'}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={draft.fields.length >= FORM_FIELDS_MAX}
              onClick={() => {
                setOpen((current) => [...current.slice(0, draft.fields.length), true])
                setDraft((current) => ({
                  ...current,
                  fields: [...current.fields, newField('text', current.fields)],
                }))
              }}
            >
              フィールドを追加
            </Button>
          </div>
          {errors.fields && (
            <div className="mt-4">
              <Alert tone="error">{errors.fields}</Alert>
            </div>
          )}
          <div className="mt-4 space-y-4">
            {draft.fields.map((field, index) => {
              const prefix = `fields.${index}`
              const hasError = Object.keys(errors).some((key) => key.startsWith(`${prefix}.`))
              const expanded = isOpen(index) || hasError
              const bodyId = `form-field-${index}-body`
              return (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are fully controlled; keying by name would remount (and blur) the row on every keystroke.
                  key={index}
                  className="border border-neutral-200 bg-white p-5"
                >
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 ${expanded ? 'border-b border-neutral-200 pb-4' : ''}`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {field.label || `フィールド ${index + 1}`}
                      </p>
                      <p className="mt-0.5 text-xs text-neutral-600">
                        {fieldTypeLabels[field.type]}
                        {field.required && ' ・ 必須'}
                        {field.name && ` ・ ${field.name}`}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="small"
                        variant="secondary"
                        aria-expanded={expanded}
                        aria-controls={bodyId}
                        disabled={hasError}
                        onClick={() =>
                          setOpen((current) => {
                            const next = draft.fields.map((_, i) => current[i] ?? true)
                            next[index] = !expanded
                            return next
                          })
                        }
                      >
                        {expanded ? '閉じる' : '編集'}
                      </Button>
                      <Button
                        type="button"
                        size="small"
                        variant="secondary"
                        aria-label={`フィールド ${index + 1} を上へ移動`}
                        disabled={index === 0}
                        onClick={() => {
                          setOpen((current) => moveOpen(current, index, -1))
                          change('fields', moveField(draft.fields, index, -1))
                        }}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="small"
                        variant="secondary"
                        aria-label={`フィールド ${index + 1} を下へ移動`}
                        disabled={index === draft.fields.length - 1}
                        onClick={() => {
                          setOpen((current) => moveOpen(current, index, 1))
                          change('fields', moveField(draft.fields, index, 1))
                        }}
                      >
                        ↓
                      </Button>
                      <MoreActions
                        label={`フィールド ${index + 1} のその他の操作`}
                        actions={[
                          {
                            label: 'フィールドを削除',
                            run: () => {
                              setOpen((current) => current.filter((_, i) => i !== index))
                              change(
                                'fields',
                                draft.fields.filter((_, fieldIndex) => fieldIndex !== index),
                              )
                            },
                          },
                        ]}
                      />
                    </div>
                  </div>

                  <div id={bodyId} hidden={!expanded} className="mt-5 grid gap-5 sm:grid-cols-2">
                    <Field label="種類" error={errors[`${prefix}.type`]}>
                      <select
                        className={inputClass}
                        value={field.type}
                        onChange={(event) =>
                          updateField(index, (current) =>
                            changeFieldType(current, event.target.value as FormFieldType),
                          )
                        }
                      >
                        {FORM_FIELD_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {fieldTypeLabels[type]}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="ラベル" error={errors[`${prefix}.label`]}>
                      <input
                        className={inputClass}
                        value={field.label}
                        required
                        onChange={(event) =>
                          updateField(index, (current) => ({
                            ...current,
                            label: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <Field
                      label="名前"
                      error={errors[`${prefix}.name`]}
                      hint="半角英小文字・数字・_ を使います。送信データのキーになります。"
                    >
                      <input
                        className={inputClass}
                        value={field.name}
                        required
                        pattern={FORM_FIELD_NAME_PATTERN.source}
                        onChange={(event) =>
                          updateField(index, (current) => ({
                            ...current,
                            name: event.target.value,
                          }))
                        }
                      />
                    </Field>
                    <label className="flex items-center gap-2 self-end py-2 text-sm font-medium text-neutral-800">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(event) =>
                          updateField(index, (current) => ({
                            ...current,
                            required: event.target.checked,
                          }))
                        }
                      />
                      必須
                    </label>
                    {usesPlaceholder(field) && (
                      <Field label="プレースホルダー" error={errors[`${prefix}.placeholder`]}>
                        <input
                          className={inputClass}
                          value={field.placeholder ?? ''}
                          onChange={(event) =>
                            updateField(index, (current) => ({
                              ...current,
                              placeholder: event.target.value || null,
                            }))
                          }
                        />
                      </Field>
                    )}
                    <Field label="ヘルプ" error={errors[`${prefix}.help`]}>
                      <input
                        className={inputClass}
                        value={field.help ?? ''}
                        onChange={(event) =>
                          updateField(index, (current) => ({
                            ...current,
                            help: event.target.value || null,
                          }))
                        }
                      />
                    </Field>
                    {'maxLength' in field && (
                      <Field label="最大文字数" error={errors[`${prefix}.maxLength`]}>
                        <input
                          className={inputClass}
                          type="number"
                          min={1}
                          max={field.type === 'textarea' ? 10_000 : 500}
                          value={field.maxLength}
                          onChange={(event) =>
                            updateField(index, (current) =>
                              'maxLength' in current
                                ? { ...current, maxLength: Number(event.target.value) }
                                : current,
                            )
                          }
                        />
                      </Field>
                    )}
                    {field.type === 'number' && (
                      <>
                        <Field label="最小値 (任意)" error={errors[`${prefix}.min`]}>
                          <input
                            className={inputClass}
                            type="number"
                            step="any"
                            value={field.min ?? ''}
                            onChange={(event) =>
                              updateField(index, (current) =>
                                current.type === 'number'
                                  ? {
                                      ...current,
                                      min:
                                        event.target.value === ''
                                          ? null
                                          : Number(event.target.value),
                                    }
                                  : current,
                              )
                            }
                          />
                        </Field>
                        <Field label="最大値 (任意)" error={errors[`${prefix}.max`]}>
                          <input
                            className={inputClass}
                            type="number"
                            step="any"
                            value={field.max ?? ''}
                            onChange={(event) =>
                              updateField(index, (current) =>
                                current.type === 'number'
                                  ? {
                                      ...current,
                                      max:
                                        event.target.value === ''
                                          ? null
                                          : Number(event.target.value),
                                    }
                                  : current,
                              )
                            }
                          />
                        </Field>
                        <label className="flex items-center gap-2 self-end py-2 text-sm font-medium text-neutral-800">
                          <input
                            type="checkbox"
                            checked={field.integer}
                            onChange={(event) =>
                              updateField(index, (current) =>
                                current.type === 'number'
                                  ? { ...current, integer: event.target.checked }
                                  : current,
                              )
                            }
                          />
                          整数だけ受け付ける
                        </label>
                      </>
                    )}
                    {field.type === 'textarea' && (
                      <Field label="行数" error={errors[`${prefix}.rows`]}>
                        <input
                          className={inputClass}
                          type="number"
                          min={2}
                          max={20}
                          value={field.rows}
                          onChange={(event) =>
                            updateField(index, (current) =>
                              current.type === 'textarea'
                                ? { ...current, rows: Number(event.target.value) }
                                : current,
                            )
                          }
                        />
                      </Field>
                    )}
                  </div>

                  {hasOptions(field) && (
                    <div hidden={!expanded} className="mt-5 border-t border-neutral-200 pt-5">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-sm font-semibold">選択肢</h3>
                        <Button
                          type="button"
                          size="small"
                          variant="secondary"
                          disabled={field.options.length >= 50}
                          onClick={() =>
                            updateField(index, (current) =>
                              hasOptions(current)
                                ? {
                                    ...current,
                                    options: [
                                      ...current.options,
                                      { value: nextOptionValue(current), label: '' },
                                    ],
                                  }
                                : current,
                            )
                          }
                        >
                          追加
                        </Button>
                      </div>
                      {errors[`${prefix}.options`] && (
                        <p role="alert" className="mt-2 text-xs text-red-700">
                          {errors[`${prefix}.options`]}
                        </p>
                      )}
                      <div className="mt-3 space-y-3">
                        {field.options.map((option, optionIndex) => (
                          <div
                            // biome-ignore lint/suspicious/noArrayIndexKey: same as the field rows above.
                            key={optionIndex}
                            className="grid gap-3 border border-neutral-200 p-3 sm:grid-cols-[1fr_1fr_auto]"
                          >
                            <Field
                              label="値"
                              error={errors[`${prefix}.options.${optionIndex}.value`]}
                            >
                              <input
                                className={inputClass}
                                value={option.value}
                                required
                                onChange={(event) =>
                                  updateField(index, (current) =>
                                    hasOptions(current)
                                      ? {
                                          ...current,
                                          options: current.options.map(
                                            (currentOption, currentIndex) =>
                                              currentIndex === optionIndex
                                                ? { ...currentOption, value: event.target.value }
                                                : currentOption,
                                          ),
                                        }
                                      : current,
                                  )
                                }
                              />
                            </Field>
                            <Field
                              label="表示名"
                              error={errors[`${prefix}.options.${optionIndex}.label`]}
                            >
                              <input
                                className={inputClass}
                                value={option.label}
                                required
                                onChange={(event) =>
                                  updateField(index, (current) =>
                                    hasOptions(current)
                                      ? {
                                          ...current,
                                          options: current.options.map(
                                            (currentOption, currentIndex) =>
                                              currentIndex === optionIndex
                                                ? { ...currentOption, label: event.target.value }
                                                : currentOption,
                                          ),
                                        }
                                      : current,
                                  )
                                }
                              />
                            </Field>
                            <div className="flex items-end">
                              <Button
                                type="button"
                                size="small"
                                variant="secondary"
                                onClick={() =>
                                  updateField(index, (current) =>
                                    hasOptions(current)
                                      ? {
                                          ...current,
                                          options: current.options.filter(
                                            (_, currentIndex) => currentIndex !== optionIndex,
                                          ),
                                        }
                                      : current,
                                  )
                                }
                              >
                                削除
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      </fieldset>
    </form>
  )
}
