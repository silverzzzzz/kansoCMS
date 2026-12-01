import {
  type APIRequestContext,
  test as base,
  expect,
  type Locator,
  type Page,
} from '@playwright/test'
import { adminRequest, cleanupE2E, shareSession } from './helpers.ts'

/** Editing scenarios use the same administrator across fresh browser contexts. */
export const test = base.extend<object, { api: APIRequestContext }>({
  api: [
    async ({ playwright }, use, worker) => {
      const api = await adminRequest(playwright.request, worker.project)
      try {
        try {
          await use(api)
        } finally {
          await cleanupE2E(api)
        }
      } finally {
        await api.dispose()
      }
    },
    { scope: 'worker' },
  ],
  page: async ({ page, api }, use) => {
    await shareSession(page.context(), api)
    await use(page)
  },
})

/**
 * Selects text in the body editor with the keyboard and returns once `selected` stays
 * selected. 20 ms after the editor takes the focus, ProseMirror writes its own selection
 * back into the page (prosemirror-view, `handlers.focus`); keys pressed within that time,
 * as a test presses them, lose their selection (about 1 run in 20 on a fresh page). A
 * person never types that fast, so the keys are simply pressed again.
 */
export async function selectWithKeys(body: Locator, keys: string[], selected: string) {
  await expect(async () => {
    for (const key of keys) await body.press(key)
    // Well past ProseMirror's 20 ms, so a write-back after the focus has happened.
    await body.page().waitForTimeout(100)
    expect(await body.evaluate(() => document.getSelection()?.toString())).toBe(selected)
  }).toPass({ timeout: 10_000 })
}

/** The post and page editors name the save button after its effect. */
export const saveButton = (page: Page) =>
  page.getByRole('button', {
    name: /^(下書きを保存|公開する|更新する|公開を予約|下書きに戻して保存)$/,
  })
