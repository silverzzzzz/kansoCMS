import type { RichTextDoc } from '@kanso/shared'
import { describe, expect, it } from 'vitest'
import {
  contentPayload,
  contentValue,
  mergeConfirmedContent,
  parsePageDraft,
  parsePostDraft,
  titleSlug,
  trimTrailingEmptyParagraphs,
} from './content-values.ts'
import { toDateTimeLocal } from './datetime.ts'

describe('content editor values', () => {
  it('retains a publication timestamp generated while the author is still typing', () => {
    const stored = '2026-11-26T01:23:45.000Z'
    const submitted = { ...contentValue(), title: ' 初稿 ', excerpt: '  要約  ' }
    const confirmed = {
      ...submitted,
      title: '初稿',
      excerpt: '要約',
      publishedAt: toDateTimeLocal(stored),
    }
    const current = { ...submitted, title: '通信中に追記' }
    const merged = mergeConfirmedContent(submitted, confirmed, current)
    expect(merged.title).toBe('通信中に追記')
    expect(merged.excerpt).toBe('要約')
    expect(contentPayload(merged, stored).publishedAt).toBe(stored)
  })
  it('uses the same editable fallback for Japanese titles and preserves valid generated slugs at the length limit', () => {
    expect(titleSlug('お知らせ', 'post-12345678')).toBe('post-12345678')
    expect(titleSlug(' Édition 旅行 ', 'post-12345678')).toBe('edition')
    expect(titleSlug(`${'a'.repeat(119)} b`, 'post-12345678')).toBe('a'.repeat(119))
    expect(titleSlug('  ', 'post-12345678')).toBe('')
  })

  it('keeps the precision of an unchanged publication date across repeated saves', () => {
    const stored = '2026-11-26T01:23:45.678Z'
    const content = { ...contentValue(), publishedAt: toDateTimeLocal(stored) }
    expect(contentPayload(content, stored).publishedAt).toBe(stored)
    expect(contentPayload({ ...content, publishedAt: '' }, stored).publishedAt).toBeNull()
  })

  it('restores incomplete input, including values that need correction before saving', () => {
    const content = { ...contentValue(), slug: '入力中', manualSlug: true }
    const post = {
      content,
      coverMediaId: 12,
      pinned: true,
      fields: { memo: '下書き' },
      tagIds: [],
      categoryIds: Array.from({ length: 51 }, (_, i) => i + 1),
    }
    expect(parsePostDraft(post)).toEqual(post)
    const page = { content, sortOrder: 4, parentId: 8, templateId: 'richtext', sections: null }
    // A draft kept before the page CSS existed comes back with none.
    expect(parsePageDraft(page)).toEqual({ ...page, customCss: '' })
    const styled = { ...page, customCss: 'p { margin: 0 }' }
    expect(parsePageDraft(styled)).toEqual(styled)
    expect(parsePageDraft({ ...page, customCss: 42 })).toBeNull()
    expect(parsePageDraft({ ...page, content: { ...content, bodyJson: {} } })).toBeNull()
    expect(parsePostDraft(page)).toBeNull()
  })

  it('does not count or keep the empty paragraphs the editor adds below a final block', () => {
    const block = { type: 'rawHtml' as const, attrs: { html: '<div>x</div>' } }
    const text = { type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'a' }] }
    const doc = (...content: RichTextDoc['content']) => ({ type: 'doc' as const, content })
    expect(trimTrailingEmptyParagraphs(doc(text, block, { type: 'paragraph' }))).toEqual(
      doc(text, block),
    )
    expect(
      trimTrailingEmptyParagraphs(
        doc(block, { type: 'paragraph', content: [] }, { type: 'paragraph' }),
      ),
    ).toEqual(doc(block))
    // Empty paragraphs in the middle and paragraphs with text stay; a blank body keeps its one.
    const middle = doc({ type: 'paragraph' }, block, text)
    expect(trimTrailingEmptyParagraphs(middle)).toBe(middle)
    expect(trimTrailingEmptyParagraphs(doc({ type: 'paragraph' }))).toEqual(
      doc({ type: 'paragraph' }),
    )
    // A stored body that ends with them opens without them, so opening it is not an edit.
    const stored = {
      title: 'ページ',
      slug: 'page',
      status: 'published',
      publishedAt: null,
      bodyJson: doc(text, block, { type: 'paragraph' }),
      excerpt: null,
      seoTitle: null,
      seoDescription: null,
      ogMediaId: null,
      noindex: false,
      canonicalUrl: null,
    } as Parameters<typeof contentValue>[0]
    expect(contentValue(stored).bodyJson).toEqual(doc(text, block))
  })
})
