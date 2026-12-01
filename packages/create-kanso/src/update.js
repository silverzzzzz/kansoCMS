import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { readFile, realpath, rm } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { COMMIT_ID, normalizeGitHubUrl, RECORD_FILE, templateVersion } from './upstream.js'

/**
 * `pnpm kanso:update`: merges a kansoCMS release into a site created with
 * `create-kanso`. The site is a copy without shared history, so the first run
 * records the commit it was copied from (`kanso-upstream.json`) as a merge
 * parent; from then on Git itself knows what the site already contains and
 * every update is an ordinary three-way merge. Nothing is installed, migrated
 * or deployed here.
 */

export const UPDATE_USAGE = `Usage: pnpm kanso:update [version] [options]

Merges a kansoCMS release into this site (a project created with create-kanso).
Nothing is deployed: afterwards run the checks, pnpm db:migrate and pnpm run deploy yourself.

  [version]            Release to take in, such as 0.3.0 (default: the newest)
  --dry-run            Show what would be merged and change nothing
  --base <commit>      kansoCMS commit this site was copied from (default: ${RECORD_FILE})
  --repository <url>   Where to fetch kansoCMS from (default: ${RECORD_FILE})
  --help               Show this help`

/** Files a site replaces with its own; the site's version always wins. */
const SITE_OWNED = ['README.md']
/** Paths `create-kanso` leaves out of a site; kept out unless the site added them itself. */
const NOT_COPIED = ['docs/tasks']
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/

/** A problem the person running the command can fix; shown without a stack trace. */
export class UpdateError extends Error {}

/** @typedef {{ok: boolean, out: string, err: string}} GitResult */

/** @param {string} cwd @param {string[]} args @param {{allowFailure?: boolean}} [options]
 * @returns {GitResult} */
function git(cwd, args, options = {}) {
  const result = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error) throw new UpdateError(`Could not run git: ${result.error.message}`)
  const [out, err] = [result.stdout.trim(), result.stderr.trim()]
  if (result.status !== 0 && !options.allowFailure) {
    throw new UpdateError(`git ${args[0]} failed:\n${err || out}`)
  }
  return { ok: result.status === 0, out, err }
}

/** @param {string} a @param {string} b Positive when tag `a` is the newer release. */
function compareTags(a, b) {
  const [left, right] = [a, b].map((tag) => tag.slice(1).split('.').map(Number))
  for (let index = 0; index < 3; index++) {
    const difference = (left?.[index] ?? 0) - (right?.[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/**
 * A repository to fetch from: a GitHub remote (normalised to https, credentials dropped),
 * another https URL, or an existing local directory. Anything Git could read as an option
 * or as a command to run (`ext::…`) is refused.
 * @param {string} value @param {string} cwd */
export function fetchSource(value, cwd) {
  const github = normalizeGitHubUrl(value)
  if (github) return github
  if (/^https:\/\/[^\s]+$/.test(value) && !value.includes('::')) return value
  if (!value.startsWith('-') && !value.includes('::')) {
    try {
      const path = resolve(cwd, value)
      if (lstatSync(path).isDirectory()) return path
    } catch {
      // Falls through to the error below.
    }
  }
  throw new UpdateError(
    `Cannot fetch kansoCMS from "${value}". Use an https URL such as https://github.com/silverzzzzz/kansoCMS.`,
  )
}

/** @param {string} cwd
 * @returns {Promise<{repository?: unknown, commit?: unknown, modified?: unknown} | null>} */
async function readRecord(cwd) {
  let text
  try {
    text = await readFile(resolve(cwd, RECORD_FILE), 'utf8')
  } catch {
    return null
  }
  try {
    const record = JSON.parse(text)
    return typeof record === 'object' && record !== null ? record : null
  } catch {
    throw new UpdateError(`${RECORD_FILE} is not valid JSON.`)
  }
}

/** The marks of the releases after `from` in the site's `releases.json`.
 * @param {string} cwd @param {string | null} from */
async function releaseMarks(cwd, from) {
  const marks = { security: false, migrations: false, breaking: false }
  try {
    const manifest = JSON.parse(await readFile(resolve(cwd, 'releases.json'), 'utf8'))
    for (const release of Array.isArray(manifest?.releases) ? manifest.releases : []) {
      if (typeof release?.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(release.version)) continue
      if (from && compareTags(`v${release.version}`, `v${from}`) <= 0) continue
      marks.security ||= release.security === true
      marks.migrations ||= release.migrations === true
      marks.breaking ||= release.breaking === true
    }
  } catch {
    // No readable list: no marks.
  }
  return marks
}

/**
 * @typedef {object} UpdateOptions
 * @property {string} [cwd] Root of the site (default: the current directory).
 * @property {string} [version] Release to merge, with or without the leading `v`.
 * @property {string} [base] Overrides the commit in the record.
 * @property {string} [repository] Overrides the repository in the record.
 * @property {boolean} [dryRun]
 * @property {(message: string) => void} [log]
 */

/**
 * @typedef {object} UpdateResult
 * @property {'updated' | 'current' | 'conflicts' | 'dry-run'} status
 * @property {string} version Release that was (or would be) merged, without the `v`.
 * @property {string | null} from Version of the site before the update.
 * @property {string} previousHead Commit the site was at before the command ran.
 * @property {string[]} conflicts Files left for the person to resolve.
 * @property {boolean} firstUpdate The starting point had to be recorded in this run.
 * @property {string} changes What changes upstream between the site's copy and the release.
 * @property {{security: boolean, migrations: boolean, breaking: boolean}} marks
 */

/** @param {UpdateOptions} [options] @returns {Promise<UpdateResult>} */
export async function updateSite(options = {}) {
  const cwd = resolve(options.cwd ?? '.')
  const log = options.log ?? (() => {})

  // 1. The site: a clean branch at the root of its own repository.
  const top = git(cwd, ['rev-parse', '--show-toplevel'], { allowFailure: true })
  if (!top.ok) {
    throw new UpdateError('This directory is not a Git repository. Run the command in your site.')
  }
  if (relative(await realpath(top.out), await realpath(cwd)) !== '') {
    throw new UpdateError(`Run the command from the root of the site: ${top.out}`)
  }
  const head = git(cwd, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFailure: true })
  if (!head.ok) {
    throw new UpdateError('This repository has no commits yet. Commit your site first.')
  }
  if (!git(cwd, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true }).ok) {
    throw new UpdateError('HEAD is detached. Check out a branch first.')
  }
  if (git(cwd, ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], { allowFailure: true }).ok) {
    throw new UpdateError(
      'A merge is in progress. Finish it (git commit) or cancel it (git merge --abort) first.',
    )
  }
  if (git(cwd, ['status', '--porcelain']).out !== '') {
    throw new UpdateError(
      'There are uncommitted changes. Commit or stash them first, so the update can be undone.',
    )
  }

  // 2. Where kansoCMS comes from.
  const record = await readRecord(cwd)
  const repositoryValue =
    options.repository ?? (typeof record?.repository === 'string' ? record.repository : undefined)
  if (!repositoryValue) {
    throw new UpdateError(
      `${RECORD_FILE} was not found. It is written by create-kanso; for an older site pass --repository <url> and --base <commit> (the kansoCMS commit the site was copied from). In a clone of kansoCMS itself, use git pull.`,
    )
  }
  const repository = fetchSource(repositoryValue, cwd)
  const base = options.base ?? (typeof record?.commit === 'string' ? record.commit : undefined)

  // 3. Fetch into refs of our own: the site's branches, tags and remotes stay as they are.
  log(`Fetching kansoCMS from ${repository}`)
  git(cwd, [
    'fetch',
    '--quiet',
    '--no-tags',
    '--force',
    // Drop releases fetched earlier that this repository does not have (any more).
    '--prune',
    repository,
    '+HEAD:refs/kanso/head',
    '+refs/tags/v*:refs/kanso/tags/v*',
  ])

  // 4. The release to merge.
  const tags = git(cwd, ['for-each-ref', '--format=%(refname:strip=3)', 'refs/kanso/tags'])
    .out.split('\n')
    .filter((tag) => RELEASE_TAG.test(tag))
    .sort((a, b) => compareTags(b, a))
  const wanted = options.version ? `v${options.version.replace(/^v/, '')}` : tags[0]
  if (!wanted) throw new UpdateError(`${repository} has no release tags (vX.Y.Z) yet.`)
  if (!tags.includes(wanted)) {
    throw new UpdateError(
      `Release ${wanted} was not found in ${repository}. Newest releases: ${tags.slice(0, 5).join(', ') || 'none'}.`,
    )
  }
  const target = git(cwd, ['rev-parse', '--verify', `refs/kanso/tags/${wanted}^{commit}`]).out
  const from = await templateVersion(cwd)
  /** @type {UpdateResult} */
  const result = {
    status: 'current',
    version: wanted.slice(1),
    from,
    previousHead: head.out,
    conflicts: [],
    firstUpdate: false,
    changes: '',
    marks: { security: false, migrations: false, breaking: false },
  }
  if (git(cwd, ['merge-base', '--is-ancestor', target, 'HEAD'], { allowFailure: true }).ok) {
    return result
  }

  // 5. The starting point. A site that already shares history with kansoCMS needs none.
  const shared = git(cwd, ['merge-base', 'HEAD', target], { allowFailure: true })
  result.firstUpdate = !shared.ok
  if (result.firstUpdate) {
    if (!base || !COMMIT_ID.test(base)) {
      throw new UpdateError(
        `${RECORD_FILE} does not say which kansoCMS commit this site was copied from. Find it (the date in "created" helps) and pass --base <commit>.`,
      )
    }
    if (!git(cwd, ['cat-file', '-e', `${base}^{commit}`], { allowFailure: true }).ok) {
      throw new UpdateError(
        `Commit ${base} is not in ${repository}. The site may have been copied from a commit that was never pushed; pass --base <commit> with the nearest kansoCMS commit.`,
      )
    }
    // Copied from that release or from a later commit: the site has it already.
    if (git(cwd, ['merge-base', '--is-ancestor', target, base], { allowFailure: true }).ok) {
      return result
    }
    if (record?.modified === true) {
      log(
        'Note: the site was copied from a checkout with uncommitted changes, so more files than usual may conflict.',
      )
    }
  }
  const startingPoint = result.firstUpdate ? /** @type {string} */ (base) : shared.out
  result.changes = git(cwd, ['diff', '--shortstat', startingPoint, target, '--', '.']).out
  if (options.dryRun) {
    result.status = 'dry-run'
    return result
  }

  // 6. Record the starting point (first time only), then merge.
  if (result.firstUpdate) {
    git(cwd, [
      'merge',
      '-s',
      'ours',
      '--allow-unrelated-histories',
      '--no-edit',
      '-m',
      `Record the kansoCMS commit this site was created from (${startingPoint.slice(0, 12)})`,
      startingPoint,
    ])
  }
  const merge = git(cwd, ['merge', '--no-ff', '--no-commit', target], { allowFailure: true })
  if (!git(cwd, ['rev-parse', '--verify', '-q', 'MERGE_HEAD'], { allowFailure: true }).ok) {
    // No merge was started: either there was nothing to merge, or Git refused.
    if (merge.ok) return result
    throw new UpdateError(`git merge failed:\n${merge.err || merge.out}`)
  }

  // 7. Paths the site keeps its own way.
  for (const path of SITE_OWNED) {
    if (git(cwd, ['cat-file', '-e', `HEAD:${path}`], { allowFailure: true }).ok) {
      git(cwd, ['checkout', 'HEAD', '--', path])
    } else {
      git(cwd, ['rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', path])
      await rm(resolve(cwd, path), { recursive: true, force: true })
    }
  }
  for (const path of NOT_COPIED) {
    if (git(cwd, ['ls-tree', '-r', '--name-only', 'HEAD', '--', path]).out !== '') continue
    git(cwd, ['rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', path])
    await rm(resolve(cwd, path), { recursive: true, force: true })
  }

  result.conflicts = git(cwd, ['diff', '--name-only', '--diff-filter=U'])
    .out.split('\n')
    .filter(Boolean)
  if (result.conflicts.length > 0) {
    result.status = 'conflicts'
    return result
  }
  git(cwd, ['commit', '--no-edit', '-q', '-m', `Update kansoCMS to ${wanted}`])
  result.status = 'updated'
  result.marks = await releaseMarks(cwd, from)
  return result
}

/** @typedef {{version?: string, base?: string, repository?: string, dryRun: boolean, help: boolean}} UpdateArgs */

/** @param {string[]} argv @returns {UpdateArgs} */
export function parseUpdateArgs(argv) {
  /** @type {UpdateArgs} */
  const args = { dryRun: false, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === undefined) continue
    if (arg === '--base' || arg === '--repository') {
      const value = argv[++index]
      if (!value || value.startsWith('--')) {
        throw new UpdateError(`Missing value for ${arg}.\n\n${UPDATE_USAGE}`)
      }
      if (arg === '--base') args.base = value
      else args.repository = value
    } else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--help' || arg === '-h') args.help = true
    else if (arg.startsWith('-')) throw new UpdateError(`Unknown option: ${arg}\n\n${UPDATE_USAGE}`)
    else if (args.version !== undefined) {
      throw new UpdateError(`Only one version is allowed.\n\n${UPDATE_USAGE}`)
    } else if (!/^v?\d+\.\d+\.\d+$/.test(arg)) {
      throw new UpdateError(`"${arg}" is not a version such as 0.3.0.\n\n${UPDATE_USAGE}`)
    } else args.version = arg
  }
  return args
}

/** What to tell the person after `updateSite`.
 * @param {UpdateResult} result */
export function describeUpdate(result) {
  const range = result.from && result.from !== result.version ? `${result.from} -> ` : ''
  if (result.status === 'current') {
    return `This site already contains kansoCMS ${result.version}. Nothing to do.`
  }
  if (result.status === 'dry-run') {
    return [
      `Would merge kansoCMS ${range}${result.version}.`,
      `Changes in kansoCMS since this site's copy: ${result.changes || 'none'}`,
      result.firstUpdate
        ? 'First update: the commit this site was copied from would be recorded as a merge parent.'
        : '',
      'Nothing was changed.',
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (result.status === 'conflicts') {
    return [
      `kansoCMS ${result.version} changes the same lines as this site in ${result.conflicts.length} file(s):`,
      ...result.conflicts.map((file) => `  ${file}`),
      '',
      'The merge is paused. Open each file, keep what you need between the <<<<<<< and >>>>>>> marks, then:',
      '  git add <file>     for every file',
      '  git commit         finishes the update',
      'To cancel instead: git merge --abort',
    ].join('\n')
  }
  return [
    `Merged kansoCMS ${range}${result.version}. Nothing is deployed yet.`,
    result.marks.breaking
      ? 'This update changes behaviour or needs a manual step: read CHANGELOG.md first.'
      : 'What changed: CHANGELOG.md',
    '',
    'Next steps:',
    'pnpm install',
    'pnpm typecheck && pnpm check && pnpm test && pnpm build',
    result.marks.migrations
      ? 'pnpm db:migrate    # this update changes the production database; run it before the deploy'
      : 'pnpm db:migrate    # applies new migrations to production, if there are any',
    'pnpm run deploy',
    '',
    `To undo the update before you commit anything else: git reset --hard ${result.previousHead.slice(0, 12)}`,
  ].join('\n')
}

/** @param {string[]} argv @returns {Promise<number>} The exit code. */
export async function main(argv) {
  const args = parseUpdateArgs(argv)
  if (args.help) {
    console.log(UPDATE_USAGE)
    return 0
  }
  const result = await updateSite({ ...args, log: console.log })
  console.log(describeUpdate(result))
  return result.status === 'conflicts' ? 1 : 0
}
