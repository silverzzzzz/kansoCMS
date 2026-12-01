import type { CalendarEntryInput, CalendarEntryKind } from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fieldErrors } from '../../api/errors.ts'
import { formsListQuery } from '../../api/queries.ts'
import { SaveBar } from '../editing/SaveBar.tsx'
import { useEditorSave } from '../editing/useEditorSave.ts'
import { SelectField, TextareaField, TextField } from '../fields.tsx'

export type CalendarEntryDraft = {
  kind: CalendarEntryKind
  title: string
  description: string
  startDate: string
  endDate: string
  allDay: boolean
  startTime: string
  endTime: string
  url: string
  published: boolean
  /** Events only: the booking form for events that takes reservations for it. */
  bookingFormId: number | null
  /** Places, as typed. */
  capacity: string
}

export function emptyEntry(date: string, kind: CalendarEntryKind = 'event'): CalendarEntryDraft {
  return {
    kind,
    title: '',
    description: '',
    startDate: date,
    endDate: date,
    allDay: true,
    startTime: '',
    endTime: '',
    url: '',
    published: true,
    bookingFormId: null,
    capacity: '',
  }
}

export function draftOf(entry: {
  kind: CalendarEntryKind
  title: string
  description: string
  startDate: string
  endDate: string
  allDay: boolean
  startTime: string | null
  endTime: string | null
  url: string | null
  published: boolean
  bookingFormId: number | null
  capacity: number | null
}): CalendarEntryDraft {
  return {
    ...entry,
    capacity: entry.capacity === null ? '' : String(entry.capacity),
    startTime: entry.startTime ?? '',
    endTime: entry.endTime ?? '',
    url: entry.url ?? '',
  }
}

function toInput(draft: CalendarEntryDraft): CalendarEntryInput {
  return {
    ...draft,
    startTime: draft.startTime || null,
    endTime: draft.endTime || null,
    url: draft.url.trim() || null,
    bookingFormId: draft.bookingFormId,
    capacity: draft.bookingFormId === null || draft.capacity === '' ? null : Number(draft.capacity),
  }
}

const KINDS: { value: CalendarEntryKind; label: string; hint: string }[] = [
  { value: 'event', label: '予定・イベント', hint: '教室、セール、催しなど' },
  { value: 'closed', label: '休業日', hint: '臨時休業や年末年始など' },
  { value: 'hours', label: '特別な営業時間', hint: 'その日だけ時間が変わる日' },
]

/** Japanese for the server's English messages about an entry. */
const MESSAGES: Record<string, string> = {
  'An event needs a title': 'タイトルを入力してください。',
  'Give a start time': '開始時刻を入力してください。',
  'Give an end time': '終了時刻を入力してください。',
  'The end must be after the start': '終了は開始より後にしてください。',
  'The end must not be before the start': '終了日は開始日以降にしてください。',
  'An entry spans at most 366 days': '期間は 366 日までにしてください。',
  'Use an http(s) URL or a path beginning with /':
    '/ で始まるパスか、https:// で始まる URL を入力してください。',
  'Give the number of places': '定員を入力してください。',
  'Choose a booking form for events': 'イベントの予約を受け付けるフォームを選んでください。',
}

function entryErrors(error: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fieldErrors(error)).map(([path, message]) => [
      path.split('.')[0] ?? path,
      MESSAGES[message] ?? message,
    ]),
  )
}

/**
 * One calendar entry. The fields shown follow the kind: times only for timed
 * events and special hours, a link and a description for events.
 */
export function CalendarEntryForm({
  initial,
  onSave,
  initialSaved = false,
  isNew = false,
}: {
  initial: CalendarEntryDraft
  onSave: (input: CalendarEntryInput) => Promise<void | (() => Promise<void>)>
  initialSaved?: boolean
  isNew?: boolean
}) {
  const [draft, setDraft] = useState(initial)
  const save = useEditorSave({
    value: draft,
    onSave: (value) => onSave(toInput(value)),
    initialSaved,
    isNew,
  })
  const errors = entryErrors(save.error)
  const set = (patch: Partial<CalendarEntryDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))
  const isEvent = draft.kind === 'event'
  const timed = draft.kind === 'hours' || (isEvent && !draft.allDay)
  const eventForms = (useQuery(formsListQuery).data?.items ?? []).filter(
    (form) => form.kind === 'booking' && form.bookingMode === 'event',
  )
  const takesBookings = draft.bookingFormId !== null
  const firstError = Object.values(errors)[0]

  return (
    <form
      ref={save.formRef}
      className="mt-6 space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        void save.submit()
      }}
    >
      <SaveBar save={save} error={firstError ? '入力内容を確認してください。' : undefined} />
      <fieldset
        disabled={isNew && save.pending}
        className="min-w-0 space-y-5 border border-neutral-200 bg-white p-5"
      >
        <fieldset>
          <legend className="text-sm font-medium text-neutral-800">種類</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {KINDS.map((kind) => (
              <label
                key={kind.value}
                className="flex cursor-pointer items-start gap-2 border border-neutral-300 bg-white p-3 text-sm has-[:checked]:border-neutral-950"
              >
                <input
                  type="radio"
                  name="kind"
                  value={kind.value}
                  checked={draft.kind === kind.value}
                  onChange={() => set({ kind: kind.value })}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium">{kind.label}</span>
                  <span className="block text-xs text-neutral-600">{kind.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <TextField
          label={isEvent ? 'タイトル' : '表示する名前 (任意)'}
          hint={
            draft.kind === 'closed'
              ? '例: 年末年始休業。カレンダーの休業日に添えて表示します。'
              : draft.kind === 'hours'
                ? '例: 短縮営業。'
                : undefined
          }
          name="title"
          maxLength={120}
          required={isEvent}
          value={draft.title}
          error={errors.title}
          onChange={(event) => set({ title: event.target.value })}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="開始日"
            type="date"
            name="startDate"
            required
            value={draft.startDate}
            error={errors.startDate}
            onChange={(event) => {
              const startDate = event.target.value
              // Keep a one-day entry one day long while the start moves.
              set({
                startDate,
                endDate:
                  draft.endDate === draft.startDate || draft.endDate < startDate
                    ? startDate
                    : draft.endDate,
              })
            }}
          />
          <TextField
            label="終了日"
            type="date"
            name="endDate"
            required
            min={draft.startDate}
            value={draft.endDate}
            error={errors.endDate}
            onChange={(event) => set({ endDate: event.target.value })}
          />
        </div>

        {isEvent && (
          <label className="flex items-center gap-2 text-sm font-medium text-neutral-800">
            <input
              type="checkbox"
              checked={draft.allDay}
              onChange={(event) => set({ allDay: event.target.checked })}
            />
            終日
          </label>
        )}

        {timed && (
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label="開始時刻"
              type="time"
              name="startTime"
              required
              value={draft.startTime}
              error={errors.startTime}
              onChange={(event) => set({ startTime: event.target.value })}
            />
            <TextField
              label={draft.kind === 'hours' ? '終了時刻' : '終了時刻 (任意)'}
              type="time"
              name="endTime"
              required={draft.kind === 'hours'}
              value={draft.endTime}
              error={errors.endTime}
              onChange={(event) => set({ endTime: event.target.value })}
            />
          </div>
        )}

        {isEvent && (
          <>
            <TextareaField
              label="説明 (任意)"
              name="description"
              rows={4}
              maxLength={2000}
              value={draft.description}
              error={errors.description}
              onChange={(event) => set({ description: event.target.value })}
            />
            <TextField
              label="リンク先 (任意)"
              hint="公開カレンダーの予定から開くページです。/ で始まるパスか URL を入力します。"
              name="url"
              value={draft.url}
              error={errors.url}
              onChange={(event) => set({ url: event.target.value })}
            />
          </>
        )}

        {isEvent && (eventForms.length > 0 || takesBookings) && (
          <div className="space-y-4 border-t border-neutral-200 pt-5">
            <label className="flex items-start gap-2 text-sm text-neutral-800">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={takesBookings}
                onChange={(event) =>
                  set({ bookingFormId: event.target.checked ? (eventForms[0]?.id ?? null) : null })
                }
              />
              <span>
                <span className="block font-medium">この予定で予約を受け付ける</span>
                <span className="block text-xs text-neutral-600">
                  イベントの予約フォームから、定員まで申し込めるようにします。
                </span>
              </span>
            </label>
            {takesBookings && (
              <div className="grid gap-5 sm:grid-cols-2">
                <SelectField
                  label="予約フォーム"
                  name="bookingFormId"
                  value={String(draft.bookingFormId)}
                  error={errors.bookingFormId}
                  onChange={(event) => set({ bookingFormId: Number(event.target.value) })}
                >
                  {eventForms.map((form) => (
                    <option key={form.id} value={form.id}>
                      {form.name}
                    </option>
                  ))}
                  {!eventForms.some((form) => form.id === draft.bookingFormId) && (
                    <option value={String(draft.bookingFormId)}>(選べないフォーム)</option>
                  )}
                </SelectField>
                <TextField
                  label="定員"
                  type="number"
                  inputMode="numeric"
                  name="capacity"
                  min={1}
                  max={10_000}
                  step={1}
                  required
                  value={draft.capacity}
                  error={errors.capacity}
                  onChange={(event) => set({ capacity: event.target.value })}
                />
              </div>
            )}
          </div>
        )}

        <label className="flex items-start gap-2 text-sm text-neutral-800">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.published}
            onChange={(event) => set({ published: event.target.checked })}
          />
          <span>
            <span className="block font-medium">公開する</span>
            <span className="block text-xs text-neutral-600">
              外すと管理画面のカレンダーにだけ表示します。
            </span>
          </span>
        </label>
      </fieldset>
    </form>
  )
}
