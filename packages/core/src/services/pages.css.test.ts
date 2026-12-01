import { importBundleSchema } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestKanso, type TestKanso } from '../testing/index.ts'

const admin = { allowRawHtml: true }
const editor = { allowRawHtml: false }
const CSS = '.gcal-frame { width: 100%; aspect-ratio: 4 / 3; }'

describe('page CSS', () => {
  let site: TestKanso

  beforeEach(() => {
    site = createTestKanso()
  })
  afterEach(() => site.close())

  it('is set by administrators; others may save the page as long as they leave it', async () => {
    const page = await site.kanso.pages.create(
      { title: '営業日', slug: 'hours', customCss: `  ${CSS}\n` },
      admin,
    )
    expect(page.customCss).toBe(CSS)
    const blank = await site.kanso.pages.create(
      { title: '空', slug: 'blank', customCss: ' \n' },
      admin,
    )
    expect(blank.customCss).toBeNull()

    await expect(
      site.kanso.pages.create({ title: '編集者', slug: 'by-editor', customCss: CSS }, editor),
    ).rejects.toMatchObject({ code: 'forbidden', message: 'Custom CSS is for administrators' })

    const kept = await site.kanso.pages.update(
      page.id,
      { title: '営業日 (更新)', customCss: CSS },
      { ...editor, userId: null },
    )
    expect(kept).toMatchObject({ title: '営業日 (更新)', customCss: CSS })
    for (const customCss of ['body { color: red }', null]) {
      await expect(
        site.kanso.pages.update(page.id, { customCss }, { ...editor, userId: null }),
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
  })

  it('is kept in revisions, restored by administrators, and copied with the page', async () => {
    const page = await site.kanso.pages.create(
      { title: '営業日', slug: 'hours', customCss: CSS },
      admin,
    )
    await site.kanso.pages.update(
      page.id,
      { customCss: 'p { margin: 0 }' },
      { ...admin, userId: null },
    )
    const [revision] = await site.kanso.revisions.list('page', page.id)
    expect(revision).toBeDefined()
    const id = revision?.id ?? 0

    await expect(
      site.kanso.pages.restoreRevision(page.id, id, { ...editor, userId: null }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const restored = await site.kanso.pages.restoreRevision(page.id, id, { ...admin, userId: null })
    expect(restored.customCss).toBe(CSS)

    const copy = await site.kanso.pages.duplicate(page.id, admin)
    expect(copy.customCss).toBe(CSS)
  })

  it('moves with the export', async () => {
    await site.kanso.pages.create(
      { title: '営業日', slug: 'hours', status: 'published', customCss: CSS },
      admin,
    )
    const exported = await site.kanso.transfer.export({ settings: false })
    expect(exported.pages[0]?.customCss).toBe(CSS)

    const target = createTestKanso()
    try {
      const context = { ...admin, userId: null, canImportSettings: true, turnstileAvailable: false }
      await target.kanso.transfer.import(importBundleSchema.parse(exported), context)
      const [page] = (await target.kanso.pages.list({})).items
      expect((await target.kanso.pages.get(page?.id ?? 0)).customCss).toBe(CSS)
      // The same file again changes nothing.
      const again = await target.kanso.transfer.import(importBundleSchema.parse(exported), context)
      expect(again.updated).toBe(0)
    } finally {
      target.close()
    }
  })
})
