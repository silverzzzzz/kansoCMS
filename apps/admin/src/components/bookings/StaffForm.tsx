import {
  calendarSettingsSchema,
  type StaffInput,
  type StaffMember,
  type WeeklyHours,
} from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fieldErrors } from '../../api/errors.ts'
import { calendarSettingsQuery } from '../../api/queries.ts'
import { WeeklyHoursEditor } from '../calendar/WeeklyHoursEditor.tsx'
import { SaveBar } from '../editing/SaveBar.tsx'
import { useEditorSave } from '../editing/useEditorSave.ts'
import { TextareaField, TextField } from '../fields.tsx'

export type StaffDraft = {
  name: string
  description: string
  sortOrder: number
  active: boolean
  /** Own hours are kept while switched off, so switching back loses nothing. */
  ownHours: boolean
  hours: WeeklyHours
}

export function emptyStaff(businessHours: WeeklyHours, sortOrder = 0): StaffDraft {
  return {
    name: '',
    description: '',
    sortOrder,
    active: true,
    ownHours: false,
    hours: businessHours,
  }
}

export function staffDraftOf(member: StaffMember, businessHours: WeeklyHours): StaffDraft {
  return {
    name: member.name,
    description: member.description,
    sortOrder: member.sortOrder,
    active: member.active,
    ownHours: member.hours !== null,
    hours: member.hours ?? businessHours,
  }
}

function toInput(draft: StaffDraft): StaffInput {
  return {
    name: draft.name,
    description: draft.description,
    sortOrder: draft.sortOrder,
    active: draft.active,
    hours: draft.ownHours ? draft.hours : null,
  }
}

/** One staff member: name, introduction, whether they take bookings, and when they work. */
export function StaffForm({
  initial,
  onSave,
  isNew = false,
  initialSaved = false,
}: {
  initial: StaffDraft
  initialSaved?: boolean
  onSave: (input: StaffInput) => Promise<void | (() => Promise<void>)>
  isNew?: boolean
}) {
  const [draft, setDraft] = useState(initial)
  const weekStartsOn = (useQuery(calendarSettingsQuery).data ?? calendarSettingsSchema.parse({}))
    .weekStartsOn
  const save = useEditorSave({
    value: draft,
    onSave: (value) => onSave(toInput(value)),
    isNew,
    initialSaved,
  })
  const errors = fieldErrors(save.error)
  const set = (patch: Partial<StaffDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const invalidHours = Object.keys(errors).some((path) => path.startsWith('hours'))

  return (
    <form
      ref={save.formRef}
      className="mt-6 space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        void save.submit()
      }}
    >
      <SaveBar
        save={save}
        error={
          invalidHours
            ? '時間帯は開始より後に終了し、重ならないように並べてください。'
            : Object.keys(errors).length > 0
              ? '入力内容を確認してください。'
              : undefined
        }
      />
      <fieldset
        disabled={isNew && save.pending}
        className="min-w-0 space-y-5 border border-neutral-200 bg-white p-5"
      >
        <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
          <TextField
            label="名前"
            hint="予約の画面でお客さんに見える名前です。ほかの担当者と同じ名前は使えません。"
            name="name"
            required
            maxLength={80}
            value={draft.name}
            error={errors.name}
            onChange={(event) => set({ name: event.target.value })}
          />
          <TextField
            label="表示順"
            hint="小さい順に並びます。"
            type="number"
            name="sortOrder"
            min={0}
            max={10_000}
            step={1}
            required
            value={Number.isNaN(draft.sortOrder) ? '' : draft.sortOrder}
            error={errors.sortOrder}
            onChange={(event) =>
              set({
                sortOrder: event.target.value === '' ? Number.NaN : Number(event.target.value),
              })
            }
          />
        </div>
        <TextareaField
          label="紹介 (任意)"
          hint="担当者を選ぶ画面で、名前の下に表示します。"
          name="description"
          rows={3}
          maxLength={500}
          value={draft.description}
          error={errors.description}
          onChange={(event) => set({ description: event.target.value })}
        />
        <label className="flex items-start gap-2 text-sm text-neutral-800">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.active}
            onChange={(event) => set({ active: event.target.checked })}
          />
          <span>
            <span className="block font-medium">予約を受け付ける</span>
            <span className="block text-xs text-neutral-600">
              外すと、お客さんが選べる担当者から外れます。入っている予約はそのまま残ります。
            </span>
          </span>
        </label>

        <fieldset>
          <legend className="text-sm font-medium text-neutral-800">受けられる時間</legend>
          <div className="mt-2 space-y-2">
            <label className="flex items-start gap-2 text-sm text-neutral-800">
              <input
                type="radio"
                name="ownHours"
                className="mt-0.5"
                checked={!draft.ownHours}
                onChange={() => set({ ownHours: false })}
              />
              <span>
                <span className="block font-medium">お店の営業時間と同じ</span>
                <span className="block text-xs text-neutral-600">
                  設定 → カレンダーの営業時間に、休業日と特別な営業時間を合わせて使います。
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-neutral-800">
              <input
                type="radio"
                name="ownHours"
                className="mt-0.5"
                checked={draft.ownHours}
                onChange={() => set({ ownHours: true })}
              />
              <span>
                <span className="block font-medium">曜日ごとに決める</span>
                <span className="block text-xs text-neutral-600">
                  お店が開いている時間のうち、ここで決めた時間だけ受け付けます。お店の休業日は休みです。
                </span>
              </span>
            </label>
          </div>
          {draft.ownHours && (
            <WeeklyHoursEditor
              hours={draft.hours}
              weekStartsOn={weekStartsOn}
              closedLabel="休み"
              onChange={(hours) => set({ hours })}
            />
          )}
        </fieldset>
      </fieldset>
    </form>
  )
}
