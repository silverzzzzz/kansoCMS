import { spawnSync } from 'node:child_process'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'

/**
 * Where a site's copy of kansoCMS came from. `create-kanso` writes it into the
 * new site; `pnpm kanso:update` reads the commit to merge later releases
 * against the right starting point.
 */
export const RECORD_FILE = 'kanso-upstream.json'

/**
 * @typedef {object} TemplateSource
 * @property {string} repository Git URL the template came from.
 * @property {string | null} ref Ref that was asked for (GitHub downloads only).
 * @property {string | null} commit Full commit id, when the source says which one it is.
 * @property {boolean} modified The source was a checkout with uncommitted changes.
 */

export const COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

const GITHUB_REMOTE =
  /^(?:https:\/\/(?:[^@/\s]*@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,104})\/?$/

/**
 * `https://github.com/<owner>/<repository>` for any spelling of a GitHub remote, or null.
 * Credentials in the URL are dropped; anything that is not GitHub is not recorded.
 * @param {string} url */
export function normalizeGitHubUrl(url) {
  const match = GITHUB_REMOTE.exec(url.trim())
  const repository = match?.[2]?.replace(/\.git$/, '')
  if (!match || !repository || /^\.+$/.test(repository)) return null
  return `https://github.com/${match[1]}/${repository}`
}

/** One git command in `dir`; its output, or null when git is missing or fails.
 * `core.fsmonitor` is switched off so that reading a checkout never runs a program its
 * configuration names.
 * @param {string} dir @param {string[]} args */
function git(dir, args) {
  const result = spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 15_000,
    windowsHide: true,
  })
  return result.status === 0 && !result.error ? result.stdout.trim() : null
}

/**
 * What git knows about a checkout used as the template. A directory that is not the
 * root of a work tree (no git, a plain folder, a subfolder of some repository) has no
 * commit of its own.
 * @param {string} dir @param {string} fallbackRepository
 * @returns {Promise<TemplateSource>} */
export async function checkoutSource(dir, fallbackRepository) {
  /** @type {TemplateSource} */
  const unknown = { repository: fallbackRepository, ref: null, commit: null, modified: false }
  const top = git(dir, ['rev-parse', '--show-toplevel'])
  if (!top) return unknown
  try {
    if (relative(await realpath(top), await realpath(dir)) !== '') return unknown
  } catch {
    return unknown
  }
  const commit = git(dir, ['rev-parse', '--verify', 'HEAD^{commit}'])
  if (!commit || !COMMIT_ID.test(commit)) return unknown
  const origin = git(dir, ['remote', 'get-url', 'origin'])
  const status = git(dir, ['status', '--porcelain'])
  return {
    repository: (origin && normalizeGitHubUrl(origin)) || fallbackRepository,
    ref: null,
    commit,
    // Unknown counts as modified: the commit is then only roughly what was copied.
    modified: status !== '',
  }
}

/** @param {string} a @param {string} b Positive when `a` is the newer `x.y.z`. */
function compareVersions(a, b) {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** The kansoCMS version of a generated site: the newest entry of its `releases.json`.
 * @param {string} target
 * @returns {Promise<string | null>} */
export async function templateVersion(target) {
  try {
    const manifest = JSON.parse(await readFile(resolve(target, 'releases.json'), 'utf8'))
    /** @type {unknown[]} */
    const releases = Array.isArray(manifest?.releases) ? manifest.releases : []
    /** @type {string[]} */
    const versions = []
    for (const release of releases) {
      const version =
        typeof release === 'object' && release !== null && 'version' in release
          ? release.version
          : undefined
      if (typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)) versions.push(version)
    }
    return versions.sort((a, b) => compareVersions(b, a))[0] ?? null
  } catch {
    return null
  }
}

/**
 * @param {string} target @param {TemplateSource} source @param {Date} [now]
 * @returns {Promise<Record<string, unknown>>} The record that was written. */
export async function writeUpstreamRecord(target, source, now = new Date()) {
  const record = {
    note: 'Where this copy of kansoCMS came from. `pnpm kanso:update` merges later releases starting from `commit`; see docs/deploy.md.',
    repository: source.repository,
    ref: source.ref,
    commit: source.commit,
    modified: source.modified,
    version: await templateVersion(target),
    created: now.toISOString().slice(0, 10),
  }
  await writeFile(resolve(target, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`)
  return record
}
