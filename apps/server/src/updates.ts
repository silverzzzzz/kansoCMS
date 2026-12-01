import type { Kanso } from '@kanso/core'
import {
  newerReleases,
  type Release,
  releaseSchema,
  SETTINGS_KEYS,
  type UpdateCheckError,
  type UpdateState,
  updateStateSchema,
} from '@kanso/shared'
import { z } from 'zod'
import type { Bindings } from './env.ts'
import { KANSO_VERSION } from './release.ts'

/**
 * Update notice (Phase 18). Once a day the Worker reads the public release
 * list of the repository named in `UPDATE_REPOSITORY` and keeps the entries
 * that are newer than itself; the admin shows them. Nothing is installed: the
 * site owner updates the site by hand.
 *
 * What leaves the Worker is one GET for a public file, built from scratch: no
 * cookie, no query string, no client address and nothing about the site. (For
 * every `fetch()` a Worker makes, Cloudflare itself adds a `CF-Worker` header
 * with the name of the zone the Worker runs on.) The reply is treated as
 * untrusted: it is capped in size, parsed as JSON and reduced to the fields of
 * `releaseSchema`; links are built here from the configured repository, never
 * taken from the reply.
 */

/** GitHub `owner/repository`. */
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.+$)[A-Za-z0-9._-]{1,100}$/
const MANIFEST_BYTES = 64 * 1024
/** Entries looked at in one reply; keeps the work bounded on the Free plan's CPU budget. */
const MANIFEST_ENTRIES = 300
const TIMEOUT_MS = 10_000
/** A manual check within this time of the last one returns the stored result. */
export const CHECK_INTERVAL_MS = 60_000

export type UpdateSource = { repository: string; manifestUrl: string }

/** Where release information comes from, or null when checks are off. */
export function updateSource(
  env: Partial<Pick<Bindings, 'UPDATE_REPOSITORY'>>,
): UpdateSource | null {
  const repository = (env.UPDATE_REPOSITORY ?? '').trim()
  if (!REPOSITORY.test(repository)) return null
  return {
    repository,
    manifestUrl: `https://raw.githubusercontent.com/${repository}/HEAD/releases.json`,
  }
}

class CheckFailed extends Error {
  constructor(readonly code: UpdateCheckError) {
    super(code)
  }
}

/** The body as text, or `too_large` as soon as it passes `limit` bytes. */
async function readCapped(response: Response, limit: number): Promise<string> {
  if (Number(response.headers.get('content-length') ?? '0') > limit) {
    throw new CheckFailed('too_large')
  }
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel().catch(() => undefined)
      throw new CheckFailed('too_large')
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

/**
 * Entries that do not match the schema are skipped rather than failing the
 * whole list, so a field or version format added by a later kansoCMS does not
 * silence the notice on older sites.
 */
function parseReleases(text: string): Release[] {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new CheckFailed('invalid')
  }
  const entries =
    typeof json === 'object' && json !== null && 'releases' in json ? json.releases : undefined
  if (!Array.isArray(entries)) throw new CheckFailed('invalid')
  const releases: Release[] = []
  for (const entry of entries.slice(0, MANIFEST_ENTRIES)) {
    const parsed = releaseSchema.safeParse(entry)
    if (parsed.success) releases.push(parsed.data)
  }
  if (entries.length > 0 && releases.length === 0) throw new CheckFailed('invalid')
  return releases
}

async function fetchReleases(source: UpdateSource, fetcher: typeof fetch): Promise<Release[]> {
  let text: string
  try {
    const response = await fetcher(source.manifestUrl, {
      headers: { accept: 'application/json, text/plain', 'user-agent': 'kansoCMS-update-check' },
      // A redirect would send the request to a host nobody configured.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status !== 200) {
      // Not read, so let go of it: an unread body keeps the connection open.
      await response.body?.cancel().catch(() => undefined)
      throw new CheckFailed('http')
    }
    text = await readCapped(response, MANIFEST_BYTES)
  } catch (error) {
    throw error instanceof CheckFailed ? error : new CheckFailed('network')
  }
  return parseReleases(text)
}

/** The stored result; a row this version cannot read counts as "never checked". */
export async function readUpdateState(kanso: Kanso): Promise<UpdateState> {
  const raw = await kanso.settings.get(SETTINGS_KEYS.updates, z.unknown())
  const parsed = updateStateSchema.safeParse(raw)
  return parsed.success ? parsed.data : updateStateSchema.parse({})
}

export type CheckOptions = {
  /** Replaces the global `fetch` in tests. */
  fetcher?: typeof fetch
  now?: Date
}

/**
 * Reads the release list and stores what is newer than this build. Returns
 * null without any request when checks are off. A failed check keeps the
 * releases of the last successful one and records why it failed.
 */
export async function checkForUpdates(
  kanso: Kanso,
  env: Bindings,
  options: CheckOptions = {},
): Promise<UpdateState | null> {
  const source = updateSource(env)
  if (!source) return null
  const now = (options.now ?? new Date()).toISOString()
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init))

  let releases: Release[] | undefined
  let failure: UpdateCheckError | undefined
  try {
    releases = await fetchReleases(source, fetcher)
  } catch (error) {
    failure = error instanceof CheckFailed ? error.code : 'network'
  }

  if (releases === undefined) {
    const previous = await readUpdateState(kanso)
    return kanso.settings.set(SETTINGS_KEYS.updates, updateStateSchema, {
      ...previous,
      attemptedAt: now,
      error: failure ?? 'network',
    })
  }
  return kanso.settings.set(SETTINGS_KEYS.updates, updateStateSchema, {
    checkedAt: now,
    attemptedAt: now,
    error: null,
    releases: newerReleases(releases, KANSO_VERSION),
  })
}

export type UpdateView = {
  /** The version this Worker runs. */
  current: string
  /** `owner/repository` the check reads, or null when checks are off. */
  repository: string | null
  checkedAt: string | null
  attemptedAt: string | null
  /** The last check failed; `releases` is what the last successful one found. */
  failed: boolean
  /** Releases newer than `current`, newest first. */
  releases: (Release & { notesUrl: string })[]
  /** Whether any of them carries the flag. */
  security: boolean
  migrations: boolean
  breaking: boolean
  /** The update steps in the repository's deployment guide. */
  guideUrl: string | null
}

/** GitHub's anchor for the changelog heading `## v1.2.3`. */
function notesUrl(repository: string, version: string): string {
  return `https://github.com/${repository}/blob/HEAD/CHANGELOG.md#v${version.replaceAll('.', '')}`
}

/**
 * What the admin shows. The stored releases are compared with the running
 * version again, so the notice disappears as soon as an updated Worker is
 * deployed, without waiting for the next check.
 */
export function updateView(
  state: UpdateState,
  env: Partial<Pick<Bindings, 'UPDATE_REPOSITORY'>>,
): UpdateView {
  const source = updateSource(env)
  if (!source) {
    return {
      current: KANSO_VERSION,
      repository: null,
      checkedAt: null,
      attemptedAt: null,
      failed: false,
      releases: [],
      security: false,
      migrations: false,
      breaking: false,
      guideUrl: null,
    }
  }
  const releases = newerReleases(state.releases, KANSO_VERSION)
  return {
    current: KANSO_VERSION,
    repository: source.repository,
    checkedAt: state.checkedAt,
    attemptedAt: state.attemptedAt,
    failed: state.error !== null,
    releases: releases.map((release) => ({
      ...release,
      notesUrl: notesUrl(source.repository, release.version),
    })),
    security: releases.some((release) => release.security),
    migrations: releases.some((release) => release.migrations),
    breaking: releases.some((release) => release.breaking),
    guideUrl: `https://github.com/${source.repository}/blob/HEAD/docs/deploy.md#${encodeURIComponent('更新するとき')}`,
  }
}
