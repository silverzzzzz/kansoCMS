import { formFieldListSchema, formsSettingsSchema, SETTINGS_KEYS } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp } from '../testing.ts'

const context = { allowRawHtml: false }

/** A form with every choice type, posted the way a browser posts it. */
describe('choice, date and number fields over a real database', () => {
  let test: TestApp

  beforeEach(async () => {
    test = createTestApp()
    await test.kanso.forms.create(
      {
        slug: 'survey',
        name: 'アンケート',
        fields: formFieldListSchema.parse([
          { type: 'text', name: 'name', label: 'お名前', required: true },
          {
            type: 'radio',
            name: 'plan',
            label: 'プラン',
            required: true,
            options: [
              { value: 'basic', label: 'ベーシック' },
              { value: 'pro', label: 'プロ' },
            ],
          },
          {
            type: 'checkboxes',
            name: 'topics',
            label: '関心',
            options: [
              { value: 'news', label: 'お知らせ' },
              { value: 'events', label: 'イベント' },
              { value: 'jobs', label: '採用' },
            ],
          },
          { type: 'date', name: 'day', label: '希望日' },
          { type: 'number', name: 'people', label: '人数', min: 1, max: 8 },
        ]),
        notifyTo: 'shop@example.com',
        successMessage: '受け付けました。',
        redirectUrl: null,
        turnstile: false,
      },
      { turnstileAvailable: false },
    )
    await test.kanso.settings.set(SETTINGS_KEYS.forms, formsSettingsSchema, {
      fromEmail: 'noreply@example.com',
      fromName: '',
      notifyTo: '',
      turnstileSiteKey: '',
    })
    await test.kanso.pages.create(
      {
        slug: 'survey',
        title: 'アンケート',
        status: 'published',
        bodyJson: { type: 'doc', content: [{ type: 'form', attrs: { slug: 'survey' } }] },
      },
      context,
    )
  })
  afterEach(() => {
    test.close()
    vi.restoreAllMocks()
  })

  async function post(body: string) {
    const response = await test.request('/survey', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    await test.flush()
    return response
  }

  it('stores every ticked box and mails the labels', async () => {
    const response = await post(
      '_form=survey&name=%E5%B1%B1%E7%94%B0&plan=pro&topics=jobs&topics=news&day=2026-12-24&people=3',
    )
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('受け付けました。')

    const form = await test.kanso.forms.findBySlug('survey')
    const { items } = await test.kanso.forms.submissions.list({ formId: form?.id ?? 0 })
    expect(items[0]?.dataJson).toEqual({
      name: '山田',
      plan: 'pro',
      topics: ['news', 'jobs'],
      day: '2026-12-24',
      people: '3',
    })

    const send = test.env.EMAIL.send as unknown as ReturnType<typeof vi.fn>
    expect(send).toHaveBeenCalledOnce()
    const mail = send.mock.calls[0]?.[0] as { text: string }
    expect(mail.text).toContain('プラン: プロ')
    expect(mail.text).toContain('関心: お知らせ, 採用')
    expect(mail.text).toContain('希望日: 2026-12-24')
  })

  it('shows the errors and keeps what was ticked', async () => {
    const response = await post(
      '_form=survey&name=A&plan=gold&topics=events&day=2026-02-30&people=0',
    )
    expect(response.status).toBe(422)
    const html = await response.text()
    // The site is Japanese by default.
    expect(html).toContain('選択肢から選んでください')
    expect(html).toContain('日付を入力してください')
    expect(html).toContain('1 以上を入力してください')
    // What the visitor ticked is still ticked.
    expect(html).toMatch(/value="events" checked=""/)
  })
})
