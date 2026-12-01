import { z } from 'zod'

/** `1.2.3`: three numbers without leading zeros; no pre-release or build suffix. */
const VERSION = /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/

export const versionSchema = z.string().regex(VERSION)

/**
 * One entry of `releases.json`. The same file is bundled into the Worker (what
 * this code is) and read from the upstream repository (what exists), so the
 * schema also guards text that arrives over the network: nothing in it is a
 * URL or markup, and `summary` is shown as plain text.
 */
export const releaseSchema = z.object({
  version: versionSchema,
  /** Release day, `YYYY-MM-DD`. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** One line for the admin notice. */
  summary: z.string().trim().max(200).default(''),
  /** Fixes a vulnerability. */
  security: z.boolean().default(false),
  /** Adds a database migration (`pnpm db:migrate` before the deploy). */
  migrations: z.boolean().default(false),
  /** Changes behaviour or needs a manual step; the changelog says which. */
  breaking: z.boolean().default(false),
})
export type Release = z.infer<typeof releaseSchema>

export const releaseManifestSchema = z.object({
  releases: z.array(releaseSchema),
})
export type ReleaseManifest = z.infer<typeof releaseManifestSchema>

/** How many releases a site remembers; older entries of a long manifest are dropped. */
export const RELEASES_KEPT = 100

/** Negative when `a` is older than `b`, positive when newer, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** Newest first, one entry per version (the first one listed wins). */
export function sortReleases(releases: Release[]): Release[] {
  const byVersion = new Map<string, Release>()
  for (const release of releases) {
    if (!byVersion.has(release.version)) byVersion.set(release.version, release)
  }
  return [...byVersion.values()].sort((a, b) => compareVersions(b.version, a.version))
}

/** The releases after `current`, newest first, at most `RELEASES_KEPT`. */
export function newerReleases(releases: Release[], current: string): Release[] {
  return sortReleases(releases)
    .filter((release) => compareVersions(release.version, current) > 0)
    .slice(0, RELEASES_KEPT)
}

/** Why the last update check did not produce a result. */
export const UPDATE_CHECK_ERRORS = ['network', 'http', 'too_large', 'invalid'] as const
export type UpdateCheckError = (typeof UPDATE_CHECK_ERRORS)[number]

/**
 * What the daily update check leaves in the `settings` table. A failed check
 * only changes `attemptedAt` and `error`: the releases of the last successful
 * one stay.
 */
export const updateStateSchema = z.object({
  /** When the last successful check finished. */
  checkedAt: z.iso.datetime().nullable().default(null),
  /** When the last check ran, successful or not. */
  attemptedAt: z.iso.datetime().nullable().default(null),
  error: z.enum(UPDATE_CHECK_ERRORS).nullable().default(null),
  /** Releases newer than the version that ran the check. */
  releases: z.array(releaseSchema).default([]),
})
export type UpdateState = z.infer<typeof updateStateSchema>
