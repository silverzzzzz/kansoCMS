import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { commitFiles, git } from './git.fixture.js'
import { archive } from './tar.fixture.js'
import { loadTemplate, UPSTREAM } from './template.js'
import {
  checkoutSource,
  normalizeGitHubUrl,
  RECORD_FILE,
  templateVersion,
  writeUpstreamRecord,
} from './upstream.js'

/** @type {string[]} */
const temporary = []
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'kanso-upstream-'))
  temporary.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const SHA = '3ee540fb2cd4aa74c91dd9537e18afa46cbd9c35'

describe('GitHub remotes', () => {
  it.each([
    ['https://github.com/silverzzzzz/kansoCMS', 'https://github.com/silverzzzzz/kansoCMS'],
    ['https://github.com/silverzzzzz/kansoCMS.git', 'https://github.com/silverzzzzz/kansoCMS'],
    ['https://github.com/acme/kanso.plus/', 'https://github.com/acme/kanso.plus'],
    ['git@github.com:acme/site.git', 'https://github.com/acme/site'],
    ['ssh://git@github.com/acme/site.git', 'https://github.com/acme/site'],
    ['  https://github.com/acme/site  ', 'https://github.com/acme/site'],
  ])('reads %s', (url, expected) => {
    expect(normalizeGitHubUrl(url)).toBe(expected)
  })

  it('drops credentials', () => {
    expect(normalizeGitHubUrl('https://user:ghp_secret@github.com/acme/site.git')).toBe(
      'https://github.com/acme/site',
    )
    expect(normalizeGitHubUrl('https://x-access-token@github.com/acme/site')).toBe(
      'https://github.com/acme/site',
    )
  })

  it.each([
    'https://gitlab.com/acme/site',
    'https://github.com.evil.example/acme/site',
    'https://evil.example/github.com/acme/site',
    'http://github.com/acme/site',
    'https://github.com/acme',
    'https://github.com/acme/site/tree/main',
    'https://github.com/acme/..',
    'https://github.com/acme/.git',
    'C:/Users/someone/kansoCMS',
    '../kansoCMS',
    'ext::sh -c "id"',
    '',
  ])('does not record %s', (url) => {
    expect(normalizeGitHubUrl(url)).toBeNull()
  })
})

describe('where a template came from', () => {
  it('reads the commit of a downloaded archive from its header', async () => {
    const target = await fixture()
    const tarball = archive([
      { name: 'pax_global_header', type: 'g', body: `52 comment=${SHA}\n` },
      { name: 'kansoCMS-main/', type: '5' },
      { name: 'kansoCMS-main/package.json', body: '{}' },
    ])
    /** @type {typeof fetch} */
    const fetcher = async () => new Response(tarball)
    const original = globalThis.fetch
    globalThis.fetch = fetcher
    try {
      expect(await loadTemplate(target, { ref: 'v0.1.0' })).toEqual({
        repository: UPSTREAM,
        ref: 'v0.1.0',
        commit: SHA,
        modified: false,
      })
    } finally {
      globalThis.fetch = original
    }
    expect(await readFile(join(target, 'package.json'), 'utf8')).toBe('{}')
  })

  it('reads the commit of a local archive, or none when the archive has no header', async () => {
    const dir = await fixture()
    const withHeader = join(dir, 'a.tar.gz')
    const without = join(dir, 'b.tar.gz')
    await writeFile(
      withHeader,
      archive([
        { name: 'pax_global_header', type: 'g', body: `52 comment=${SHA}\n` },
        { name: 'repo/file.txt', body: 'x' },
      ]),
    )
    await writeFile(without, archive([{ name: 'repo/file.txt', body: 'x' }]))

    expect(await loadTemplate(await fixture(), { ref: 'main', from: withHeader })).toEqual({
      repository: UPSTREAM,
      ref: null,
      commit: SHA,
      modified: false,
    })
    expect((await loadTemplate(await fixture(), { ref: 'main', from: without })).commit).toBeNull()
  })

  it('ignores a header comment that is not a commit id', async () => {
    const dir = await fixture()
    const file = join(dir, 'a.tar.gz')
    await writeFile(
      file,
      archive([
        { name: 'pax_global_header', type: 'g', body: '30 comment=not-a-commit-id\n' },
        { name: 'repo/file.txt', body: 'x' },
      ]),
    )
    expect((await loadTemplate(await fixture(), { ref: 'main', from: file })).commit).toBeNull()
  })

  it('reads commit, origin and local changes of a checkout', async () => {
    const source = await fixture()
    git(source, ['init', '-q'])
    const commit = await commitFiles(source, { 'package.json': '{}' }, 'first')
    git(source, ['remote', 'add', 'origin', 'https://user:ghp_secret@github.com/acme/fork.git'])

    expect(await loadTemplate(await fixture(), { ref: 'main', from: source })).toEqual({
      repository: 'https://github.com/acme/fork',
      ref: null,
      commit,
      modified: false,
    })

    await writeFile(join(source, 'notes.txt'), 'not committed')
    expect(await checkoutSource(source, UPSTREAM)).toMatchObject({ commit, modified: true })
  })

  it('falls back to the upstream URL when the origin is not on GitHub', async () => {
    const source = await fixture()
    git(source, ['init', '-q'])
    await commitFiles(source, { 'package.json': '{}' }, 'first')
    git(source, ['remote', 'add', 'origin', 'https://gitlab.example/acme/fork.git'])
    expect((await checkoutSource(source, UPSTREAM)).repository).toBe(UPSTREAM)
  })

  it('has no commit for a plain folder or a subfolder of a repository', async () => {
    const plain = await fixture()
    await writeFile(join(plain, 'package.json'), '{}')
    expect(await checkoutSource(plain, UPSTREAM)).toEqual({
      repository: UPSTREAM,
      ref: null,
      commit: null,
      modified: false,
    })

    const repository = await fixture()
    git(repository, ['init', '-q'])
    await commitFiles(repository, { 'sub/package.json': '{}' }, 'first')
    expect((await checkoutSource(join(repository, 'sub'), UPSTREAM)).commit).toBeNull()
  })
})

describe('upstream record', () => {
  it('takes the version from the newest entry of releases.json', async () => {
    const target = await fixture()
    await writeFile(
      join(target, 'releases.json'),
      JSON.stringify({
        releases: [{ version: '0.9.0' }, { version: '0.10.1' }, { version: 'x' }, null],
      }),
    )
    expect(await templateVersion(target)).toBe('0.10.1')
  })

  it('has no version without a readable releases.json', async () => {
    const target = await fixture()
    expect(await templateVersion(target)).toBeNull()
    await writeFile(join(target, 'releases.json'), 'not json')
    expect(await templateVersion(target)).toBeNull()
    await writeFile(join(target, 'releases.json'), '{"releases":{}}')
    expect(await templateVersion(target)).toBeNull()
  })

  it('writes the record as formatted JSON', async () => {
    const target = await fixture()
    await writeFile(
      join(target, 'releases.json'),
      JSON.stringify({ releases: [{ version: '0.1.0' }] }),
    )
    await writeUpstreamRecord(
      target,
      { repository: UPSTREAM, ref: 'main', commit: SHA, modified: false },
      new Date('2026-12-01T15:00:00Z'),
    )

    const text = await readFile(join(target, RECORD_FILE), 'utf8')
    expect(text.endsWith('}\n')).toBe(true)
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`)
    const { note, ...record } = JSON.parse(text)
    expect(note).toContain('pnpm kanso:update')
    expect(record).toEqual({
      repository: 'https://github.com/silverzzzzz/kansoCMS',
      ref: 'main',
      commit: SHA,
      modified: false,
      version: '0.1.0',
      created: '2026-12-01',
    })
  })
})
