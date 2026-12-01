import { z } from 'zod'
import { pageFieldsSchema } from './pages.ts'
import { postFieldsSchema } from './posts.ts'

export const REVISION_TARGETS = ['page', 'post'] as const
export type RevisionTarget = (typeof REVISION_TARGETS)[number]
export const revisionTargetSchema = z.enum(REVISION_TARGETS)

/** Snapshots from before a field existed lack it; restoring them leaves that field alone. */
export const pageRevisionSnapshotSchema = pageFieldsSchema.partial({
  sections: true,
  customCss: true,
})
export const postRevisionSnapshotSchema = postFieldsSchema.omit({ postTypeId: true })

export type PageRevisionSnapshot = z.infer<typeof pageRevisionSnapshotSchema>
export type PostRevisionSnapshot = z.infer<typeof postRevisionSnapshotSchema>
