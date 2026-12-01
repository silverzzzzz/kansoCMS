import {
  CALENDAR_RANGES_PER_DAY,
  type CalendarSettings,
  type DayHours,
  type Weekday,
} from '@kanso/shared'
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
import { orderedWeekdays, WEEKDAY_LABELS } from './labels.ts'

const smallButton =
  'border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-950'

function DayRow({
  weekday,
  day,
  onChange,
}: {
  weekday: Weekday
  day: DayHours
  onChange: (day: DayHours) => void
}) {
  const label = `${WEEKDAY_LABELS[weekday]}曜日`
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
      <span className="w-14 pt-1.5 text-sm font-medium text-neutral-800">{label}</span>
      <label className="flex items-center gap-2 pt-1.5 text-sm text-neutral-800">
        <input
          type="checkbox"
          checked={day.closed}
          onChange={(event) => onChange({ ...day, closed: event.target.checked })}
        />
        定休日
      </label>
      {!day.closed && (
        <div className="min-w-0 flex-1 space-y-2">
          {day.ranges.map((range, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a range has no identity besides its place
            <div key={index} className="flex flex-wrap items-center gap-2">
              <input
                type="time"
                aria-label={`${label}の${index + 1}つ目の開始`}
                className="admin-field px-2 py-1.5 text-sm"
                value={range.start}
                required
                onChange={(event) =>
                  onChange({
                    ...day,
                    ranges: day.ranges.map((item, i) =>
                      i === index ? { ...item, start: event.target.value } : item,
                    ),
                  })
                }
              />
              <span aria-hidden="true">–</span>
              <input
                type="time"
                aria-label={`${label}の${index + 1}つ目の終了`}
                className="admin-field px-2 py-1.5 text-sm"
                value={range.end}
                required
                onChange={(event) =>
                  onChange({
                    ...day,
                    ranges: day.ranges.map((item, i) =>
                      i === index ? { ...item, end: event.target.value } : item,
                    ),
                  })
                }
              />
              <button
                type="button"
                className={smallButton}
                aria-label={`${label}の${index + 1}つ目の時間帯を削除`}
                onClick={() =>
                  onChange({ ...day, ranges: day.ranges.filter((_, i) => i !== index) })
                }
              >
                削除
              </button>
            </div>
          ))}
          {day.ranges.length < CALENDAR_RANGES_PER_DAY && (
            <button
              type="button"
              className={smallButton}
              aria-label={`${label}に時間帯を追加`}
              onClick={() => {
                const last = day.ranges.at(-1)
                const next = last
                  ? { start: last.end, end: last.end < '23:00' ? '23:00' : '23:59' }
                  : { start: '10:00', end: '18:00' }
                onChange({ ...day, ranges: [...day.ranges, next] })
              }}
            >
              ＋ 時間帯
            </button>
          )}
        </div>
      )}
    </div>
  )
}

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
        <div className="mt-2 divide-y divide-neutral-200 border-y border-neutral-200">
          {orderedWeekdays(settings.weekStartsOn).map((weekday) => (
            <DayRow
              key={weekday}
              weekday={weekday}
              day={settings.hours[weekday]}
              onChange={(day) =>
                setSettings({ ...settings, hours: { ...settings.hours, [weekday]: day } })
              }
            />
          ))}
        </div>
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
