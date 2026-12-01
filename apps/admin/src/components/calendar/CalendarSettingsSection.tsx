import type { CalendarSettings } from '@kanso/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../../api/client.ts'
import { errorMessage, fieldErrors } from '../../api/errors.ts'
import { calendarSettingsQuery } from '../../api/queries.ts'
import { unwrap } from '../../api/request.ts'
import { SaveBar } from '../editing/SaveBar.tsx'
import { useEditorSave } from '../editing/useEditorSave.ts'
import { SelectField } from '../fields.tsx'
import { Button } from '../ui.tsx'
import { WeeklyHoursEditor } from './WeeklyHoursEditor.tsx'

function SettingsForm({ initial }: { initial: CalendarSettings }) {
  const queryClient = useQueryClient()
  const [settings, setSettings] = useState(initial)
  const save = useEditorSave({
    value: settings,
    onSave: async (value) => {
      const { calendar } = await unwrap(api.settings.calendar.$put({ json: value }))
      queryClient.setQueryData(calendarSettingsQuery.queryKey, calendar)
      return { value: calendar, apply: () => setSettings(calendar) }
    },
  })
  const invalid = Object.keys(fieldErrors(save.error)).length > 0

  return (
    <form
      ref={save.formRef}
      aria-labelledby="calendar-settings"
      className="mt-8 space-y-5 border border-neutral-200 bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault()
        void save.submit()
      }}
    >
      <h2 id="calendar-settings" className="scroll-mt-36 text-lg font-semibold">
        カレンダー
      </h2>
      <SaveBar
        save={save}
        label="カレンダーの設定を保存"
        error={
          save.error
            ? invalid
              ? '時間帯は開始より後に終了し、重ならないように並べてください。'
              : errorMessage(save.error, '保存できませんでした。')
            : undefined
        }
      />
      <label className="flex items-start gap-2 text-sm text-neutral-800">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={settings.enabled}
          onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })}
        />
        <span>
          <span className="block font-medium">カレンダーを使う</span>
          <span className="block text-xs leading-5 text-neutral-600">
            オンにすると管理画面のメニューに「カレンダー」が出て、本文に置いたカレンダーが公開ページに表示されます。オフのあいだは、登録した予定も公開ページには出ません。
          </span>
        </span>
      </label>
      <div className="max-w-xs">
        <SelectField
          label="週の始まり"
          value={settings.weekStartsOn}
          onChange={(event) =>
            setSettings({ ...settings, weekStartsOn: event.target.value as 'sun' | 'mon' })
          }
        >
          <option value="sun">日曜日</option>
          <option value="mon">月曜日</option>
        </SelectField>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-neutral-800">営業時間</legend>
        <p className="mt-1 text-xs leading-5 text-neutral-600">
          曜日ごとの営業時間です。1 日に 3
          つまで時間帯を分けられます。時間帯を入れない日は、営業日として扱い、時間は表示しません。臨時休業や特別な営業時間は、カレンダーの画面で日付ごとに登録します。
        </p>
        <WeeklyHoursEditor
          hours={settings.hours}
          weekStartsOn={settings.weekStartsOn}
          closedLabel="定休日"
          onChange={(hours) => setSettings({ ...settings, hours })}
        />
      </fieldset>
    </form>
  )
}

/** 設定 → カレンダー (administrators only, like the rest of the settings page). */
export function CalendarSettingsSection() {
  const settings = useQuery(calendarSettingsQuery)
  if (settings.error) {
    return (
      <section className="mt-8 border border-neutral-200 bg-white p-5">
        <h2 id="calendar-settings" className="scroll-mt-36 text-lg font-semibold">
          カレンダー
        </h2>
        <p className="mt-2 text-sm text-red-700">カレンダーの設定を読み込めませんでした。</p>
        <Button type="button" variant="secondary" onClick={() => void settings.refetch()}>
          再読み込み
        </Button>
      </section>
    )
  }
  if (!settings.data) return null
  return <SettingsForm initial={settings.data} />
}
