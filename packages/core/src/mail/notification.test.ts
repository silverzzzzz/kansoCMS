import { type BookingDetail, formFieldListSchema } from '@kanso/shared'
import { describe, expect, it } from 'vitest'
import { buildBookingNotification, buildSubmissionNotification } from './notification.ts'

const fields = formFieldListSchema.parse([
  { type: 'text', name: 'name', label: 'Name <required>' },
  { type: 'textarea', name: 'message', label: 'Message' },
  { type: 'checkbox', name: 'consent', label: 'I agree' },
  { type: 'checkbox', name: 'updates', label: 'Updates' },
  { type: 'text', name: 'missing', label: 'Missing' },
])

describe('buildSubmissionNotification', () => {
  it('builds ordered, escaped text and HTML bodies', () => {
    const notification = buildSubmissionNotification({
      form: { name: 'Contact & Support', fields },
      values: {
        name: `<script>alert("x")</script> & 'q'`,
        message: 'First line\nSecond line',
        consent: true,
        updates: false,
      },
      submissionId: 42,
      siteTitle: 'Example <Site>',
      adminUrl: 'https://example.com/_admin/forms/7/submissions/42',
    })

    expect(notification.subject).toBe('[Example <Site>] Contact & Support')
    expect(notification.text).toBe(
      [
        `Name <required>: <script>alert("x")</script> & 'q'`,
        'Message: First line\nSecond line',
        'I agree: Yes',
        'Updates: No',
        'Missing: ',
        '',
        'Submission #42',
        'https://example.com/_admin/forms/7/submissions/42',
      ].join('\n'),
    )
    expect(notification.html).toContain('<!doctype html>')
    expect(notification.html).toContain('<meta charset="utf-8">')
    expect(notification.html).toContain('<h1>Contact &amp; Support</h1>')
    expect(notification.html).toContain('Name &lt;required&gt;')
    expect(notification.html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;',
    )
    expect(notification.html).toContain('First line<br>Second line')
    expect(notification.html.indexOf('I agree')).toBeLessThan(notification.html.indexOf('Updates'))
    expect(notification.html).toContain('<td>Yes</td>')
    expect(notification.html).toContain('<td>No</td>')
    expect(notification.html).toContain('https://example.com/_admin/forms/7/submissions/42')
    expect(notification.html).not.toContain('<script>')
  })
})

describe('buildBookingNotification', () => {
  const booking: BookingDetail = {
    id: 5,
    formId: 7,
    submissionId: 42,
    staffId: 3,
    calendarEntryId: null,
    startDate: '2026-12-07',
    endDate: '2026-12-07',
    startTime: '10:00',
    endTime: '11:00',
    quantity: 2,
    status: 'pending',
    code: 'ABCD2345',
    createdAt: '2026-12-01T00:00:00.000Z',
    cancelledAt: null,
    formName: 'カット <予約>',
    formSlug: 'cut',
    staffName: '佐藤',
    eventTitle: null,
    customer: '山田',
    fields: formFieldListSchema.parse([
      { type: 'text', name: 'name', label: 'お名前' },
      { type: 'textarea', name: 'note', label: 'ご要望' },
      {
        type: 'checkboxes',
        name: 'menu',
        label: 'メニュー',
        options: [
          { value: 'cut', label: 'カット' },
          { value: 'color', label: 'カラー' },
        ],
      },
    ]),
    answers: { name: '山田', note: '1 行目\n<b>2 行目</b>', menu: ['cut', 'color'] },
  }
  const adminUrl = 'https://example.com/_admin/bookings/5'

  it('tells the shop what was booked, and that it waits for them', () => {
    const mail = buildBookingNotification({
      event: 'booked',
      booking,
      siteTitle: '美容室',
      adminUrl,
    })
    expect(mail.subject).toBe('[美容室] 予約 (確認待ち): カット <予約> 12月7日(月) 10:00–11:00')
    expect(mail.text).toBe(
      [
        '予約の申し込みがありました。管理画面で確定してください。',
        '',
        '予約番号: ABCD2345',
        '状態: 確認待ち',
        '日時: 12月7日(月) 10:00–11:00',
        '担当者: 佐藤',
        '数: 2',
        '',
        'お名前: 山田',
        'ご要望: 1 行目\n<b>2 行目</b>',
        'メニュー: カット、カラー',
        '',
        adminUrl,
      ].join('\n'),
    )
    expect(mail.html).toContain('<h1>カット &lt;予約&gt;</h1>')
    expect(mail.html).toContain('<td>1 行目<br>&lt;b&gt;2 行目&lt;/b&gt;</td>')
    expect(mail.html).not.toContain('<b>')
  })

  it('names a confirmed booking, a stay and a cancellation', () => {
    const confirmed = buildBookingNotification({
      event: 'booked',
      booking: { ...booking, status: 'confirmed' },
      siteTitle: '美容室',
      adminUrl,
    })
    expect(confirmed.subject).toBe('[美容室] 予約: カット <予約> 12月7日(月) 10:00–11:00')
    expect(confirmed.text.split('\n')[0]).toBe('予約が入りました。')

    const stay = buildBookingNotification({
      event: 'cancelled',
      booking: {
        ...booking,
        status: 'cancelled',
        staffName: null,
        startTime: null,
        endTime: null,
        endDate: '2026-12-09',
      },
      siteTitle: '宿',
      adminUrl,
    })
    expect(stay.subject).toBe(
      '[宿] 予約の取り消し: カット <予約> 12月7日(月)〜12月9日(水) (3 日間)',
    )
    expect(stay.text).toContain('お客さんが予約を取り消しました。\n')
    expect(stay.text).not.toContain('担当者')
  })
})
