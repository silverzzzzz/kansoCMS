import { copyFile, lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isTaskBoard, readTemplateArchive, safePath } from './tar.js'
import { checkoutSource } from './upstream.js'

export const OWNER = 'silverzzzzz'
export const REPO = 'kansoCMS'
export const UPSTREAM = `https://github.com/${OWNER}/${REPO}`

/** @param {unknown} error */
export function isMissing(error) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/** Reject existing symlinks, including ancestors of the target and --force files.
 * @param {string} path */
export async function assertNoSymlinks(path) {
  const parent = dirname(path)
  if (parent !== path) await assertNoSymlinks(parent)
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error(`Refusing symbolic link: ${path}`)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}

/** @param {string} target @param {boolean} force */
export async function prepareTarget(target, force) {
  await assertNoSymlinks(target)
  try {
    if ((await readdir(target)).length && !force) {
      throw new Error(
        `Target directory is not empty: ${target}. Use --force to overwrite matching files.`,
      )
    }
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  await mkdir(target, { recursive: true })
}

/** @param {string} target @param {string} path */
async function destination(target, path) {
  const dest = resolve(target, safePath(path))
  const rel = relative(target, dest)
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Unsafe template path: ${path}`)
  }
  await assertNoSymlinks(dest)
  return dest
}

/** @param {string} path */
export function skipLocal(path) {
  const parts = path.split('/')
  const name = parts.at(-1) ?? ''
  return (
    isTaskBoard(path) ||
    // Admin build output; builds before the move to /_admin wrote public/admin.
    ['apps/server/public/_admin', 'apps/server/public/admin'].some(
      (dir) => path === dir || path.startsWith(`${dir}/`),
    ) ||
    parts.some((part) =>
      [
        'node_modules',
        '.git',
        'dist',
        '.wrangler',
        '.astro',
        'test-results',
        'playwright-report',
      ].includes(part),
    ) ||
    name.endsWith('.tsbuildinfo') ||
    name === '.env' ||
    name === '.dev.vars' ||
    (name.startsWith('.dev.vars.') && name !== '.dev.vars.example')
  )
}

/** @param {string} source @param {string} target */
export async function copyCheckout(source, target) {
  const root = await realpath(source)
  const destRoot = await realpath(target)
  const rel = relative(root, destRoot)
  const reverse = relative(destRoot, root)
  const inside = (/** @type {string} */ path) =>
    !path || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path))
  if (inside(rel) || inside(reverse))
    throw new Error('Source and target directories must not overlap.')
  /** @param {string} directory @param {string} [prefix] */
  async function visit(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`
      if (skipLocal(path) || entry.isSymbolicLink()) continue
      const sourcePath = resolve(directory, entry.name)
      const dest = await destination(target, path)
      if (entry.isDirectory()) {
        await mkdir(dest, { recursive: true })
        await visit(sourcePath, `${path}/`)
      } else if (entry.isFile()) {
        await mkdir(dirname(dest), { recursive: true })
        await copyFile(sourcePath, dest)
      }
    }
  }
  await visit(root)
}

/** @param {Buffer} tarball @param {string} target
 * @returns {Promise<string | null>} The commit the archive was made from, when it says so. */
export async function extractTemplate(tarball, target) {
  // Parse the complete archive before writing any entries.
  const { entries, commit } = readTemplateArchive(tarball)
  for (const [path, contents] of entries) {
    const dest = await destination(target, path)
    if (contents === null) await mkdir(dest, { recursive: true })
    else {
      await mkdir(dirname(dest), { recursive: true })
      await writeFile(dest, contents)
    }
  }
  return commit
}

/** @param {string} ref @param {typeof fetch} [fetcher] */
export async function downloadTemplate(ref, fetcher = fetch) {
  try {
    const response = await fetcher(
      `https://codeload.github.com/${OWNER}/${REPO}/tar.gz/${encodeURIComponent(ref)}`,
      {
        signal: AbortSignal.timeout(30_000),
      },
    )
    if (response.status !== 200) throw new Error(`HTTP ${response.status} ${response.statusText}`)
    return Buffer.from(await response.arrayBuffer())
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const cause =
      error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : ''
    throw new Error(
      `Could not download the template: ${reason}${cause}. Use --from <dir|file.tar.gz> to work offline.`,
    )
  }
}

/** Fills `target` and says where the files came from (recorded in the new site).
 * @param {string} target @param {{from?: string, ref: string}} options
 * @returns {Promise<import('./upstream.js').TemplateSource>} */
export async function loadTemplate(target, options) {
  if (!options.from) {
    const commit = await extractTemplate(await downloadTemplate(options.ref), target)
    return { repository: UPSTREAM, ref: options.ref, commit, modified: false }
  }
  const source = resolve(options.from)
  if ((await lstat(source)).isDirectory()) {
    const origin = await checkoutSource(source, UPSTREAM)
    await copyCheckout(source, target)
    return origin
  }
  const commit = await extractTemplate(await readFile(source), target)
  return { repository: UPSTREAM, ref: null, commit, modified: false }
}
