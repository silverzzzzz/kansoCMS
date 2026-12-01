import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type APIRequestContext, expect } from '@playwright/test'
import { test } from './editor-fixtures.ts'
import { E2E_PREFIX, uniqueSuffix } from './helpers.ts'

/**
 * Importing an external calendar (Phase 21 T127): an administrator saves an
 * iCal address under 設定 → 外部カレンダー; its day off and its event show on
 * the admin calendar (read-only) and on a public calendar. The calendar is
 * served by this test on 127.0.0.1. Settings are put back afterwards.
 */

/** A date `days` ahead on the site's clock (Asia/Tokyo by default). */
function siteDate(days: number): string {
  const tokyo = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const moved = new Date(`${tokyo}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() + days)
  return moved.toISOString().slice(0, 10)
}

const compact = (date: string) => date.replaceAll('-', '')

async function serve(body: string): Promise<{ server: Server; url: string }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' })
    response.end(body)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { server, url: `http://127.0.0.1:${port}/basic.ics` }
}

async function withSettings(api: APIRequestContext, run: () => Promise<void>) {
  const calendar = (await (await api.get('/api/v1/calendar')).json()).settings
  const feed = (await (await api.get('/api/v1/settings/calendar-feed')).json()).settings
  try {
    await api.put('/api/v1/settings/calendar', { data: { ...calendar, enabled: true } })
    await run()
  } finally {
    await api.put('/api/v1/settings/calendar-feed', { data: feed })
    await api.put('/api/v1/settings/calendar', { data: calendar })
  }
}

test('外部カレンダーの iCal を取り込むと、休みと予定がカレンダーに出る', async ({ page, api }) => {
  const suffix = uniqueSuffix()
  const closedDay = siteDate(2)
  const eventDay = siteDate(3)
  const { server, url } = await serve(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `DTSTART;VALUE=DATE:${compact(closedDay)}`,
      'UID:closed@e2e',
      `SUMMARY:臨時休業 ${suffix}`,
      'END:VEVENT',
      'BEGIN:VEVENT',
      `DTSTART;TZID=Asia/Tokyo:${compact(eventDay)}T140000`,
      `DTEND;TZID=Asia/Tokyo:${compact(eventDay)}T150000`,
      'UID:event@e2e',
      `SUMMARY:説明会 ${suffix}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
  )
  try {
    await withSettings(api, async () => {
      await test.step('save the address in the settings', async () => {
        await page.goto('/_admin/settings#calendar-feed')
        const section = page.locator('form[aria-labelledby="calendar-feed"]')
        await section.getByLabel('iCal のアドレス').fill(url)
        await expect(section.getByLabel('タイトルに次の言葉を含む終日の予定')).toBeChecked()
        await section.getByRole('button', { name: '保存して取り込む' }).click()
        await expect(section.getByText(/最後に取り込んだ日時: .+・予定 2 件/)).toBeVisible()
        await expect(section.getByRole('button', { name: '今すぐ取り込む' })).toBeVisible()
      })

      await test.step('the admin calendar shows them, read-only', async () => {
        await page.goto(`/_admin/calendar?month=${eventDay.slice(0, 7)}`)
        const imported = page.getByTitle(`説明会 ${suffix} (外部カレンダーから取り込んだ予定)`)
        await expect(imported.first()).toBeVisible()
        await expect(page.getByRole('link', { name: `説明会 ${suffix}` })).toHaveCount(0)
        await page.goto(`/_admin/calendar?month=${closedDay.slice(0, 7)}`)
        await expect(page.getByText(`休み (臨時休業 ${suffix})`).first()).toBeVisible()
      })

      await test.step('a public calendar shows the day off and the event', async () => {
        const slug = `${E2E_PREFIX}calendar-feed-${suffix}`
        const created = await api.post('/api/v1/pages', {
          data: {
            title: 'E2E 取り込んだ予定',
            slug,
            status: 'published',
            bodyJson: { type: 'doc', content: [{ type: 'calendar', attrs: { view: 'list' } }] },
          },
        })
        expect(created.status(), await created.text()).toBe(201)
        await page.goto(`/${slug}`)
        const list = page.locator('.kanso-calendar__list')
        await expect(list).toContainText(`臨時休業 ${suffix}`)
        await expect(list).toContainText(`説明会 ${suffix}`)
        await expect(list).toContainText('14:00')
      })
    })
  } finally {
    server.close()
  }
})
