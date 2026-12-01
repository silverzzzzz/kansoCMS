import { describe, expect, it } from 'vitest'
import { type FeedOptions, feedEntries, parseIcal } from './ical.ts'

/** iCal text with CRLF line ends, as calendars send it. */
function ics(...lines: string[]): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n')
}

function event(...lines: string[]): string[] {
  return ['BEGIN:VEVENT', ...lines, 'END:VEVENT']
}

const december: FeedOptions = {
  siteZone: 'Asia/Tokyo',
  from: '2026-12-01',
  to: '2026-12-31',
  rule: 'keyword',
  keyword: '休',
  max: 1000,
}

function entriesOf(text: string, options: Partial<FeedOptions> = {}) {
  return feedEntries(parseIcal(text), { ...december, ...options })
}

const GOOGLE = ics(
  'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
  'BEGIN:VTIMEZONE',
  'TZID:Asia/Tokyo',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0900',
  'TZOFFSETTO:+0900',
  'DTSTART:19700101T000000',
  'END:STANDARD',
  'END:VTIMEZONE',
  ...event(
    'DTSTART;VALUE=DATE:20261209',
    'DTEND;VALUE=DATE:20261210',
    'RRULE:FREQ=WEEKLY;BYDAY=WE',
    'EXDATE;VALUE=DATE:20261223',
    'UID:weekly@google.com',
    'SUMMARY:定休日',
  ),
  ...event(
    'RECURRENCE-ID;VALUE=DATE:20261216',
    'DTSTART;VALUE=DATE:20261217',
    'DTEND;VALUE=DATE:20261218',
    'UID:weekly@google.com',
    'SUMMARY:定休日 (振替)',
  ),
  ...event(
    'DTSTART;VALUE=DATE:20261229',
    'DTEND;VALUE=DATE:20270104',
    'UID:newyear@google.com',
    'SUMMARY:年末年始休業',
  ),
  ...event(
    'DTSTART;TZID=Asia/Tokyo:20261212T130000',
    'DTEND;TZID=Asia/Tokyo:20261212T150000',
    'UID:workshop@google.com',
    'SUMMARY:ワークショップ\\, 初心者向け',
    'DESCRIPTION:持ち物:\\nなし。長い説明は折り返して',
    ' 送られてくる。',
    'URL:https://example.com/workshop',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'SUMMARY:通知の文',
    'END:VALARM',
  ),
  ...event(
    'DTSTART:20261214T010000Z',
    'DTEND:20261214T020000Z',
    'UID:utc@google.com',
    'SUMMARY:説明会',
  ),
  ...event(
    'DTSTART;VALUE=DATE:20261215',
    'DTEND;VALUE=DATE:20261216',
    'UID:private@google.com',
    'CLASS:PRIVATE',
    'SUMMARY:私用',
  ),
  ...event(
    'DTSTART;VALUE=DATE:20261216',
    'UID:hourly@google.com',
    'RRULE:FREQ=HOURLY',
    'SUMMARY:謎の繰り返し',
  ),
  ...event(
    'DTSTART;VALUE=DATE:20261218',
    'UID:cancelled@google.com',
    'STATUS:CANCELLED',
    'SUMMARY:中止',
  ),
)

describe('iCal import', () => {
  it('reads a Google calendar: days off, a moved instance, events and what it left out', () => {
    const { entries, warnings } = entriesOf(GOOGLE)
    expect(
      entries.map((entry) => [
        entry.kind,
        entry.title,
        entry.startDate,
        entry.endDate,
        entry.startTime,
        entry.endTime,
      ]),
    ).toEqual([
      ['closed', '定休日', '2026-12-09', '2026-12-09', null, null],
      ['event', 'ワークショップ, 初心者向け', '2026-12-12', '2026-12-12', '13:00', '15:00'],
      ['event', '説明会', '2026-12-14', '2026-12-14', '10:00', '11:00'],
      ['closed', '定休日 (振替)', '2026-12-17', '2026-12-17', null, null],
      ['closed', '年末年始休業', '2026-12-29', '2027-01-03', null, null],
      ['closed', '定休日', '2026-12-30', '2026-12-30', null, null],
    ])
    expect(entries.map((entry) => entry.id)).toEqual([-1, -2, -3, -4, -5, -6])
    expect(entries.every((entry) => entry.imported && entry.published)).toBe(true)
    const workshop = entries[1]
    expect(workshop?.description).toBe('持ち物:\nなし。長い説明は折り返して送られてくる。')
    expect(workshop?.url).toBe('https://example.com/workshop')
    expect(warnings).toEqual([
      { code: 'rule', title: '謎の繰り返し' },
      { code: 'private', count: 1 },
    ])
  })

  it('closes days by the chosen rule', () => {
    const kinds = (rule: FeedOptions['rule']) =>
      entriesOf(GOOGLE, { rule })
        .entries.filter((entry) => entry.kind === 'closed')
        .map((entry) => entry.title)
    expect(kinds('none')).toEqual([])
    expect(kinds('allDay')).toHaveLength(4)
    expect(
      entriesOf(GOOGLE, { keyword: '年末' }).entries.filter((e) => e.kind === 'closed'),
    ).toHaveLength(1)
  })

  it('expands monthly and yearly rules, counts and ends', () => {
    const rule = (value: string, start = '20261201') =>
      entriesOf(
        ics(...event(`DTSTART;VALUE=DATE:${start}`, `RRULE:${value}`, 'UID:r', 'SUMMARY:休み')),
        { from: '2026-12-01', to: '2027-03-31' },
      ).entries.map((entry) => entry.startDate)
    expect(rule('FREQ=MONTHLY;BYDAY=2TU')).toEqual([
      '2026-12-08',
      '2027-01-12',
      '2027-02-09',
      '2027-03-09',
    ])
    expect(rule('FREQ=MONTHLY;BYDAY=-1FR;COUNT=2')).toEqual(['2026-12-25', '2027-01-29'])
    expect(rule('FREQ=MONTHLY;BYMONTHDAY=-1;UNTIL=20270201')).toEqual(['2026-12-31', '2027-01-31'])
    expect(rule('FREQ=DAILY;INTERVAL=30')).toEqual([
      '2026-12-01',
      '2026-12-31',
      '2027-01-30',
      '2027-03-01',
      '2027-03-31',
    ])
    expect(rule('FREQ=YEARLY', '20250101')).toEqual(['2027-01-01'])
    // February never has a 31st: nothing, and no endless loop.
    expect(rule('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31')).toEqual([])
  })

  it('puts times from other zones on the site clock', () => {
    const { entries, warnings } = entriesOf(
      ics(
        ...event(
          'DTSTART;TZID=America/New_York:20261210T190000',
          'DTEND;TZID=America/New_York:20261210T200000',
          'UID:ny',
          'SUMMARY:オンライン相談',
        ),
        ...event(
          'DTSTART;TZID=Tokyo Standard Time:20261211T100000',
          'DTEND;TZID=Tokyo Standard Time:20261211T110000',
          'UID:windows',
          'SUMMARY:窓口',
        ),
        ...event('DTSTART:20261212T220000', 'DTEND:20261213T000000', 'UID:late', 'SUMMARY:夜'),
      ),
    )
    expect(
      entries.map((entry) => [entry.title, entry.startDate, entry.startTime, entry.endTime]),
    ).toEqual([
      ['オンライン相談', '2026-12-11', '09:00', '10:00'],
      ['窓口', '2026-12-11', '10:00', '11:00'],
      // Ends at midnight: the evening is all of it.
      ['夜', '2026-12-12', '22:00', null],
    ])
    expect(warnings).toEqual([{ code: 'zone', title: '窓口' }])
  })

  it('keeps the first entries when there are too many', () => {
    const { entries, warnings } = entriesOf(
      ics(...event('DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=DAILY', 'UID:d', 'SUMMARY:営業')),
      { max: 5 },
    )
    expect(entries.map((entry) => entry.startDate)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    expect(warnings).toEqual([{ code: 'limit', count: 31 }])
  })
})
