import {
  CALENDAR_RANGES_PER_DAY,
  type DayHours,
  type Weekday,
  type WeeklyHours,
} from '@kanso/shared'
import { orderedWeekdays, WEEKDAY_LABELS } from './labels.ts'

const smallButton =
  'border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-950'

function DayRow({
  weekday,
  day,
  closedLabel,
  onChange,
}: {
  weekday: Weekday
  day: DayHours
  closedLabel: string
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
        {closedLabel}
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

/** Hours for each weekday, up to three ranges a day: the shop's, or one staff member's. */
export function WeeklyHoursEditor({
  hours,
  weekStartsOn,
  closedLabel,
  onChange,
}: {
  hours: WeeklyHours
  weekStartsOn: 'sun' | 'mon'
  /** 定休日 for the shop, 休み for a person. */
  closedLabel: string
  onChange: (hours: WeeklyHours) => void
}) {
  return (
    <div className="mt-2 divide-y divide-neutral-200 border-y border-neutral-200">
      {orderedWeekdays(weekStartsOn).map((weekday) => (
        <DayRow
          key={weekday}
          weekday={weekday}
          day={hours[weekday]}
          closedLabel={closedLabel}
          onChange={(day) => onChange({ ...hours, [weekday]: day })}
        />
      ))}
    </div>
  )
}
