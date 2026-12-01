import type { BookingMode, BookingSettings } from '@kanso/shared'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { translateMessage } from '../../api/errors.ts'
import { staffListQuery } from '../../api/queries.ts'
import { TextField } from '../fields.tsx'

const MODES: { value: BookingMode; label: string; hint: string }[] = [
  { value: 'slot', label: '時間枠', hint: '美容室や相談など。日と開始時刻を選んでもらいます。' },
  { value: 'day', label: '日単位', hint: '宿泊やレンタルなど。日と日数を選んでもらいます。' },
  {
    value: 'event',
    label: 'イベント',
    hint: '教室やセミナーなど。カレンダーの予定を選んでもらいます。',
  },
]

const cardClass =
  'flex cursor-pointer items-start gap-2 border border-neutral-300 bg-white p-3 text-sm has-[:checked]:border-neutral-950'

function Choice({
  name,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string
  checked: boolean
  onChange: () => void
  label: string
  hint: ReactNode
}) {
  return (
    <label className={cardClass}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-0.5" />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs leading-5 text-neutral-600">{hint}</span>
      </span>
    </label>
  )
}

/** A whole number setting; an emptied box stays empty (and invalid) until a number is typed. */
function NumberSetting({
  label,
  hint,
  value,
  min,
  max,
  error,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  error?: string
  onChange: (value: number) => void
}) {
  return (
    <TextField
      label={label}
      hint={hint}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      required
      value={Number.isNaN(value) ? '' : value}
      error={error ? translateMessage(error) : undefined}
      onChange={(event) =>
        onChange(event.target.value === '' ? Number.NaN : Number(event.target.value))
      }
    />
  )
}

function StaffChoice({
  selected,
  error,
  onChange,
}: {
  selected: number[]
  error?: string
  onChange: (ids: number[]) => void
}) {
  const staff = useQuery(staffListQuery)
  const chosen = new Set(selected)
  return (
    <fieldset className="border-l-2 border-neutral-200 pl-4">
      <legend className="text-sm font-medium text-neutral-800">選んでもらう担当者</legend>
      {staff.data?.length === 0 ? (
        <p className="mt-2 text-sm text-neutral-700">
          担当者はまだいません。
          <Link to="/bookings/staff/new" className="underline underline-offset-4">
            担当者を追加
          </Link>
          してから選んでください。
        </p>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {staff.data?.map((member) => (
            <label key={member.id} className="flex items-center gap-2 text-sm text-neutral-800">
              <input
                type="checkbox"
                checked={chosen.has(member.id)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, member.id]
                      : selected.filter((id) => id !== member.id),
                  )
                }
              />
              {member.name}
              {!member.active && <span className="text-xs text-neutral-600">(受付停止中)</span>}
            </label>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {translateMessage(error)}
        </p>
      )}
      <p className="mt-2 text-xs leading-5 text-neutral-600">
        お客さんは、このなかから担当者を選ぶか「指名なし」を選びます。担当者ごとに、同じ時間に 1
        件ずつ受けます。
        <Link to="/bookings/staff" className="ml-1 underline underline-offset-4">
          担当者の一覧
        </Link>
      </p>
    </fieldset>
  )
}

/**
 * The booking settings of a booking form (Phase 20). What is shown follows the
 * mode: slots have a length, a step and either a capacity or staff; days have
 * units per day; events take their places from each calendar event.
 */
export function BookingSettingsPanel({
  value,
  errors,
  onChange,
}: {
  value: BookingSettings
  /** Messages by path below `booking.` (`durationMinutes`, `staffIds`, …). */
  errors: Record<string, string | undefined>
  onChange: (value: BookingSettings) => void
}) {
  const set = (patch: Partial<BookingSettings>) => onChange({ ...value, ...patch })
  const number = (key: keyof BookingSettings) => ({
    error: errors[key],
    onChange: (next: number) => set({ [key]: next }),
  })

  return (
    <div className="mt-4 space-y-6 border border-neutral-200 bg-white p-5">
      <fieldset>
        <legend className="text-sm font-medium text-neutral-800">予約の形</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {MODES.map((mode) => (
            <Choice
              key={mode.value}
              name="bookingMode"
              checked={value.mode === mode.value}
              onChange={() => set({ mode: mode.value })}
              label={mode.label}
              hint={mode.hint}
            />
          ))}
        </div>
      </fieldset>

      {value.mode === 'slot' && (
        <>
          <div className="grid gap-5 sm:grid-cols-2">
            <NumberSetting
              label="1 回の長さ (分)"
              hint="1 件の予約が枠を使う時間です。"
              value={value.durationMinutes}
              min={5}
              max={720}
              {...number('durationMinutes')}
            />
            <NumberSetting
              label="開始時刻の刻み (分)"
              hint="営業時間の始まりから、この間隔で開始時刻を並べます。"
              value={value.intervalMinutes}
              min={5}
              max={240}
              {...number('intervalMinutes')}
            />
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-neutral-800">担当者</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Choice
                name="staffMode"
                checked={value.staffMode === 'none'}
                onChange={() => set({ staffMode: 'none' })}
                label="担当者を選ばない"
                hint="同じ時間に受けられる数を決めて、その数まで受けます。"
              />
              <Choice
                name="staffMode"
                checked={value.staffMode === 'choose'}
                onChange={() => set({ staffMode: 'choose' })}
                label="担当者を選んでもらう"
                hint="お客さんが担当者か「指名なし」を選びます。"
              />
            </div>
          </fieldset>
          {value.staffMode === 'none' ? (
            <div className="max-w-xs">
              <NumberSetting
                label="同じ時間に受けられる数"
                hint="席や部屋の数です。1 なら同じ時間に 1 件だけ受けます。"
                value={value.capacity}
                min={1}
                max={1000}
                {...number('capacity')}
              />
            </div>
          ) : (
            <StaffChoice
              selected={value.staffIds}
              error={errors.staffIds}
              onChange={(staffIds) => set({ staffIds })}
            />
          )}
        </>
      )}

      {value.mode === 'day' && (
        <div className="grid gap-5 sm:grid-cols-2">
          <NumberSetting
            label="1 日に受けられる数"
            hint="部屋や貸し出す物の数です。"
            value={value.capacity}
            min={1}
            max={1000}
            {...number('capacity')}
          />
          <NumberSetting
            label="1 回で選べる日数の上限"
            value={value.maxDays}
            min={1}
            max={60}
            {...number('maxDays')}
          />
        </div>
      )}

      {value.mode === 'event' && (
        <p className="border-l-2 border-neutral-300 pl-3 text-sm leading-6 text-neutral-700">
          予約を受ける予定は、
          <Link to="/calendar" className="underline underline-offset-4">
            カレンダー
          </Link>
          で予定を開き、「このフォームで予約を受け付ける」を選んで定員を決めます。
        </p>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <NumberSetting
          label="1 件で申し込める数の上限"
          hint={
            value.mode === 'day'
              ? '部屋や台数をいくつまで選べるかです。1 なら数を聞きません。'
              : '人数をいくつまで選べるかです。1 なら数を聞きません。'
          }
          value={value.maxQuantity}
          min={1}
          max={50}
          {...number('maxQuantity')}
        />
        {value.maxQuantity > 1 && (
          <TextField
            label="数の呼び方"
            hint={
              value.mode === 'day'
                ? '予約のページで数を聞くときの言葉です。空欄なら「数」と出ます (例: 部屋数、台数)。'
                : '予約のページで数を聞くときの言葉です。空欄なら「人数」と出ます。'
            }
            value={value.quantityLabel}
            maxLength={40}
            error={errors.quantityLabel ? translateMessage(errors.quantityLabel) : undefined}
            onChange={(event) => set({ quantityLabel: event.target.value })}
          />
        )}
        <NumberSetting
          label="何日先まで受け付けるか"
          value={value.horizonDays}
          min={1}
          max={366}
          {...number('horizonDays')}
        />
        <NumberSetting
          label="何時間前まで受け付けるか"
          hint="0 なら始まる直前まで受け付けます。"
          value={value.leadHours}
          min={0}
          max={720}
          {...number('leadHours')}
        />
        <NumberSetting
          label="何時間前まで取り消せるか"
          hint="お客さんが取り消し用のリンクから取り消せる締め切りです。管理画面からはいつでも取り消せます。"
          value={value.cancelHours}
          min={0}
          max={720}
          {...number('cancelHours')}
        />
      </div>

      <fieldset>
        <legend className="text-sm font-medium text-neutral-800">確定の仕方</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Choice
            name="approval"
            checked={value.approval === 'auto'}
            onChange={() => set({ approval: 'auto' })}
            label="すぐに確定する"
            hint="空いていれば、申し込んだ時点で予約が確定します。"
          />
          <Choice
            name="approval"
            checked={value.approval === 'manual'}
            onChange={() => set({ approval: 'manual' })}
            label="お店が確認してから確定する"
            hint="管理画面で確定するまで仮の予約です。仮の予約も枠を押さえます。"
          />
        </div>
      </fieldset>
    </div>
  )
}
