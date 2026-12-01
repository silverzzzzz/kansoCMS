import { posix } from 'node:path'
import { gunzipSync } from 'node:zlib'

/** Reject unsafe paths before stripping or normalizing them.
 * @param {string} path */
export function safePath(path) {
  if (
    path.startsWith('/') ||
    path.includes('\\') ||
    path.includes(':') ||
    path.split('/').includes('..')
  )
    throw new Error(`Unsafe template path: ${path}`)
  return posix.normalize(path).replace(/\/$/, '')
}

/** @param {string} path */
export function isTaskBoard(path) {
  return path === 'docs/tasks' || path.startsWith('docs/tasks/')
}

/** The commit id that `git archive` (and so GitHub's tarballs) writes as the
 * comment of the pax global header: `52 comment=<40 hex digits>\n`.
 * @param {Buffer} record */
function paxCommit(record) {
  const match = /(?:^|\n)\d+ comment=([0-9a-f]{40}|[0-9a-f]{64})\n/.exec(record.toString('latin1'))
  return match?.[1] ?? null
}

/** Read plain ustar entries, skipping extension records and links.
 * @param {Buffer} compressed
 * @returns {{entries: Map<string, Buffer | null>, commit: string | null}} A null entry denotes
 * a directory; `commit` is the commit the archive was made from, when it says so. */
export function readTemplateArchive(compressed) {
  const tar = gunzipSync(compressed)
  /** @type {Map<string, Buffer | null>} */
  const entries = new Map()
  /** @type {string | null} */
  let commit = null
  let offset = 0
  while (offset < tar.length) {
    if (offset + 512 > tar.length) throw new Error('Truncated tar header.')
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    /** @param {number} start @param {number} length */
    const field = (start, length) =>
      header
        .subarray(start, start + length)
        .toString('utf8')
        .split('\0')[0] ?? ''
    const sizeText = field(124, 12).trim()
    if (!/^[0-7]+$/.test(sizeText)) throw new Error('Invalid tar entry size.')
    const size = Number.parseInt(sizeText, 8)
    const dataStart = offset + 512
    const next = dataStart + Math.ceil(size / 512) * 512
    if (!Number.isSafeInteger(next) || next > tar.length) throw new Error('Truncated tar entry.')
    const type = field(156, 1)
    if (type === 'g') commit ??= paxCommit(tar.subarray(dataStart, dataStart + size))
    if (type === '0' || type === '' || type === '5') {
      const prefix = field(345, 155)
      const path = safePath(`${prefix ? `${prefix}/` : ''}${field(0, 100)}`)
      const stripped = path.split('/').slice(1).join('/')
      if (stripped && !isTaskBoard(stripped)) {
        entries.set(stripped, type === '5' ? null : tar.subarray(dataStart, dataStart + size))
      }
    }
    offset = next
  }
  return { entries, commit }
}

/** The entries of `readTemplateArchive`.
 * @param {Buffer} compressed */
export function readTarGz(compressed) {
  return readTemplateArchive(compressed).entries
}
