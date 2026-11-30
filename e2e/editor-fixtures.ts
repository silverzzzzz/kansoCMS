import { type APIRequestContext, test as base, type Page } from '@playwright/test'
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

/** The post and page editors name the save button after its effect. */
export const saveButton = (page: Page) =>
  page.getByRole('button', {
    name: /^(下書きを保存|公開する|更新する|公開を予約|下書きに戻して保存)$/,
  })
