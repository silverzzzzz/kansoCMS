import { z } from 'zod'
import { baseUpdatedAtSchema, contentFieldsSchema, seoFieldsSchema } from './content.ts'
import { idSchema } from './query.ts'
import { pageSectionsSchema } from './sections.ts'
import { slugSchema } from './slug.ts'

/** Longest custom CSS of one page. */
export const PAGE_CSS_MAX_LENGTH = 20_000

/**
 * CSS for one page only, output in its `<head>`. Like raw HTML blocks, only
 * administrators may set or change it.
 */
export const pageCssSchema = z.string().max(PAGE_CSS_MAX_LENGTH).nullable()

export const pageFieldsSchema = contentFieldsSchema.extend(seoFieldsSchema.shape).extend({
  slug: slugSchema,
  parentId: idSchema.nullable(),
  sortOrder: z.number().int(),
  sections: pageSectionsSchema.nullable(),
  customCss: pageCssSchema,
})

export const createPageSchema = pageFieldsSchema.partial().required({ title: true, slug: true })
export const updatePageSchema = pageFieldsSchema
  .partial()
  .extend({ baseUpdatedAt: baseUpdatedAtSchema })

export type CreatePageInput = z.infer<typeof createPageSchema>
export type UpdatePageInput = z.infer<typeof updatePageSchema>
