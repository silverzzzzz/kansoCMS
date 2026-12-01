import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { commitFiles, git, initRepository } from './git.fixture.js'
import { loadTemplate } from './template.js'
import { describeUpdate, fetchSource, parseUpdateArgs, UpdateError, updateSite } from './update.js'
import { RECORD_FILE, writeUpstreamRecord } from './upstream.js'

// Every test builds real repositories; starting Git that often is slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

/** @type {string[]} */
const temporary = []
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'kanso-update-'))
  temporary.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })),
  )
})

/** @param {string} dir @param {string} path */
const read = (dir, path) => readFile(join(dir, path), 'utf8')

/** @param {string[]} versions @param {Record<string, object>} [extra] */
function releases(versions, extra = {}) {
  return `${JSON.stringify(
    {
      releases: versions.map((version) => ({ version, date: '2026-12-01', ...extra[version] })),
    },
    null,
    2,
  )}\n`
}

const APP = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', ''].join('\n')

/** A stand-in for the kansoCMS repository at its first release. */
async function upstreamRepository() {
  const dir = await fixture()
  initRepository(dir)
  await commitFiles(
    dir,
    {
      'package.json': '{ "name": "kanso-cms" }\n',
      'README.md': '# kansoCMS\n\nAbout the project.\n',
      'releases.json': releases(['0.1.0']),
      'config.txt': 'name = kanso\nport = 5173\n',
      'src/app.txt': APP,
      'docs/guide.md': 'guide v1\n',
      'docs/tasks/phase-1.md': 'board v1\n',
    },
    'v0.1.0',
  )
  git(dir, ['tag', 'v0.1.0'])
  return dir
}

/** What `create-kanso <site> --from <upstream>` leaves, committed as the site's first commit.
 * @param {string} upstream */
async function createSite(upstream) {
  const dir = await fixture()
  const source = await loadTemplate(dir, { ref: 'main', from: upstream })
  await writeFile(join(dir, 'README.md'), '# my site\n')
  await writeFile(join(dir, 'config.txt'), 'name = my-site\nport = 5173\n')
  await writeUpstreamRecord(dir, { ...source, repository: upstream })
  initRepository(dir)
  await commitFiles(dir, {}, 'my site')
  return dir
}

/** The next upstream release: touches code, the README and the task boards.
 * @param {string} dir */
async function releaseSecond(dir) {
  await commitFiles(
    dir,
    {
      'README.md': '# kansoCMS\n\nAbout the project, rewritten.\n',
      'releases.json': releases(['0.2.0', '0.1.0'], { '0.2.0': { migrations: true } }),
      'src/app.txt': APP.replace('seven', 'seven (improved)'),
      'src/new.txt': 'added in 0.2.0\n',
      'docs/guide.md': 'guide v2\n',
      'docs/tasks/phase-1.md': 'board v1, finished\n',
      'docs/tasks/phase-2.md': 'board v2\n',
    },
    'v0.2.0',
  )
  git(dir, ['tag', 'v0.2.0'])
}

describe('taking in a release', () => {
  it('merges what changed upstream and leaves the site its own files', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await commitFiles(
      site,
      { 'src/app.txt': APP.replace('two', 'two (site)'), 'src/site.txt': 'mine\n' },
      'site work',
    )
    const before = git(site, ['rev-parse', 'HEAD'])
    await releaseSecond(upstream)

    const result = await updateSite({ cwd: site })

    expect(result).toMatchObject({
      status: 'updated',
      version: '0.2.0',
      from: '0.1.0',
      previousHead: before,
      conflicts: [],
      firstUpdate: true,
      marks: { security: false, migrations: true, breaking: false },
    })
    // Both sides' edits to the same file, the new file and the new release list are there.
    expect(await read(site, 'src/app.txt')).toBe(
      APP.replace('two', 'two (site)').replace('seven', 'seven (improved)'),
    )
    expect(await read(site, 'src/new.txt')).toBe('added in 0.2.0\n')
    expect(await read(site, 'docs/guide.md')).toBe('guide v2\n')
    expect(await read(site, 'releases.json')).toContain('0.2.0')
    // The site's own files and its rewritten line stay.
    expect(await read(site, 'README.md')).toBe('# my site\n')
    expect(await read(site, 'config.txt')).toBe('name = my-site\nport = 5173\n')
    expect(await read(site, 'src/site.txt')).toBe('mine\n')
    expect(JSON.parse(await read(site, RECORD_FILE)).commit).toBe(
      git(upstream, ['rev-parse', 'v0.1.0']),
    )
    // The task boards are still left out, the changed one and the new one alike.
    expect(existsSync(join(site, 'docs/tasks'))).toBe(false)
    expect(git(site, ['ls-files', 'docs/tasks'])).toBe('')

    expect(git(site, ['status', '--porcelain'])).toBe('')
    expect(git(site, ['log', '-1', '--format=%s'])).toBe('Update kansoCMS to v0.2.0')
    expect(git(site, ['rev-parse', 'HEAD^2'])).toBe(git(upstream, ['rev-parse', 'v0.2.0']))
    // Nothing was added to the site's tags, branches or remotes.
    expect(git(site, ['tag', '--list'])).toBe('')
    expect(git(site, ['remote'])).toBe('')
    expect(git(site, ['branch', '--list', '--format=%(refname:short)']).split('\n')).toHaveLength(1)
  })

  it('needs no starting point the second time', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await releaseSecond(upstream)
    await updateSite({ cwd: site })

    await commitFiles(
      upstream,
      {
        'releases.json': releases(['0.3.0', '0.2.0', '0.1.0']),
        'src/new.txt': 'changed in 0.3.0\n',
      },
      'v0.3.0',
    )
    git(upstream, ['tag', 'v0.3.0'])
    // The record is gone: Git's history is enough from now on, given the repository.
    await rm(join(site, RECORD_FILE))
    await commitFiles(site, {}, 'remove the record')

    const result = await updateSite({ cwd: site, repository: upstream })

    expect(result).toMatchObject({ status: 'updated', version: '0.3.0', from: '0.2.0' })
    expect(result.firstUpdate).toBe(false)
    expect(await read(site, 'src/new.txt')).toBe('changed in 0.3.0\n')
    expect(await read(site, 'README.md')).toBe('# my site\n')
    expect(existsSync(join(site, 'docs/tasks'))).toBe(false)
  })

  it('does nothing when the site already has the newest release', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await releaseSecond(upstream)
    await updateSite({ cwd: site })
    const head = git(site, ['rev-parse', 'HEAD'])

    const result = await updateSite({ cwd: site })

    expect(result.status).toBe('current')
    expect(git(site, ['rev-parse', 'HEAD'])).toBe(head)
    expect(describeUpdate(result)).toContain('already contains kansoCMS 0.2.0')
  })

  it('works for a site copied from a commit after the last release', async () => {
    const upstream = await upstreamRepository()
    const unreleased = await commitFiles(
      upstream,
      { 'src/early.txt': 'not released yet\n' },
      'work',
    )
    const site = await createSite(upstream)
    expect(JSON.parse(await read(site, RECORD_FILE)).commit).toBe(unreleased)

    // The newest release is older than the copy: nothing to merge, and nothing is recorded.
    const head = git(site, ['rev-parse', 'HEAD'])
    expect((await updateSite({ cwd: site })).status).toBe('current')
    expect(git(site, ['rev-parse', 'HEAD'])).toBe(head)

    await releaseSecond(upstream)
    const result = await updateSite({ cwd: site })

    expect(result).toMatchObject({ status: 'updated', firstUpdate: true, version: '0.2.0' })
    expect(await read(site, 'src/early.txt')).toBe('not released yet\n')
    expect(await read(site, 'src/new.txt')).toBe('added in 0.2.0\n')
    expect(git(site, ['status', '--porcelain'])).toBe('')
  })

  it('takes the newest release by number, or the one asked for', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    for (const version of ['0.9.0', '0.10.0']) {
      await commitFiles(upstream, { 'src/new.txt': `${version}\n` }, version)
      git(upstream, ['tag', `v${version}`])
    }
    git(upstream, ['tag', 'not-a-release'])

    const dry = await updateSite({ cwd: site, dryRun: true })
    expect(dry).toMatchObject({ status: 'dry-run', version: '0.10.0', firstUpdate: true })

    const result = await updateSite({ cwd: site, version: 'v0.9.0' })
    expect(result).toMatchObject({ status: 'updated', version: '0.9.0' })
    expect(await read(site, 'src/new.txt')).toBe('0.9.0\n')
  })

  it('changes nothing in a dry run', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await releaseSecond(upstream)
    const head = git(site, ['rev-parse', 'HEAD'])

    const result = await updateSite({ cwd: site, dryRun: true })

    expect(result.status).toBe('dry-run')
    expect(result.changes).toMatch(/files? changed/)
    expect(git(site, ['rev-parse', 'HEAD'])).toBe(head)
    expect(git(site, ['status', '--porcelain'])).toBe('')
    expect(describeUpdate(result)).toContain('Would merge kansoCMS 0.1.0 -> 0.2.0.')
  })

  it('keeps upstream task boards for a site that has its own', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await commitFiles(site, { 'docs/tasks/own.md': 'my board\n' }, 'own board')
    await releaseSecond(upstream)

    const result = await updateSite({ cwd: site })

    expect(result.status).toBe('conflicts')
    // The site deleted phase-1 (it was never copied) and upstream changed it: Git asks.
    expect(result.conflicts).toEqual(['docs/tasks/phase-1.md'])
    expect(await read(site, 'docs/tasks/own.md')).toBe('my board\n')
  })
})

describe('when the site and the release change the same lines', () => {
  it('stops with the merge open and names the files', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await commitFiles(site, { 'src/app.txt': APP.replace('seven', 'seven (site)') }, 'site work')
    await releaseSecond(upstream)

    const result = await updateSite({ cwd: site })

    expect(result.status).toBe('conflicts')
    // Only the real conflict: not the README the site replaced, not the task boards.
    expect(result.conflicts).toEqual(['src/app.txt'])
    expect(await read(site, 'src/app.txt')).toContain('<<<<<<<')
    expect(await read(site, 'README.md')).toBe('# my site\n')
    expect(existsSync(join(site, 'docs/tasks'))).toBe(false)
    expect(describeUpdate(result)).toContain('git merge --abort')

    // A second run does not pile onto the open merge.
    await expect(updateSite({ cwd: site })).rejects.toThrow('A merge is in progress')

    // Resolving and committing finishes the update.
    await writeFile(join(site, 'src/app.txt'), APP.replace('seven', 'seven (both)'))
    git(site, ['add', 'src/app.txt'])
    git(site, ['commit', '-q', '--no-edit'])
    expect(git(site, ['status', '--porcelain'])).toBe('')
    expect((await updateSite({ cwd: site })).status).toBe('current')
  })

  it('can be cancelled and run again', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await commitFiles(site, { 'src/app.txt': APP.replace('seven', 'seven (site)') }, 'site work')
    await releaseSecond(upstream)

    expect((await updateSite({ cwd: site })).status).toBe('conflicts')
    git(site, ['merge', '--abort'])
    expect(git(site, ['status', '--porcelain'])).toBe('')
    expect(await read(site, 'src/app.txt')).toBe(APP.replace('seven', 'seven (site)'))

    const again = await updateSite({ cwd: site })
    expect(again.status).toBe('conflicts')
    // The starting point was recorded by the first run.
    expect(again.firstUpdate).toBe(false)
  })
})

describe('what stops an update before anything changes', () => {
  /** @param {string} site @param {import('./update.js').UpdateOptions} [options] */
  async function refusal(site, options = {}) {
    const head = git(site, ['rev-parse', 'HEAD'])
    const error = await updateSite({ cwd: site, ...options }).then(
      () => null,
      (/** @type {unknown} */ reason) => reason,
    )
    expect(error).toBeInstanceOf(UpdateError)
    expect(git(site, ['rev-parse', 'HEAD'])).toBe(head)
    return error instanceof Error ? error.message : ''
  }

  it('uncommitted changes', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await releaseSecond(upstream)
    await writeFile(join(site, 'src/site.txt'), 'not committed\n')
    expect(await refusal(site)).toContain('uncommitted changes')
  })

  it('no record of where the site came from', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await rm(join(site, RECORD_FILE))
    await commitFiles(site, {}, 'remove the record')
    expect(await refusal(site)).toContain(`${RECORD_FILE} was not found`)
    // With the repository but without the commit, the starting point is still unknown.
    await releaseSecond(upstream)
    expect(await refusal(site, { repository: upstream })).toContain('--base <commit>')
  })

  it('a starting commit the repository does not have', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await releaseSecond(upstream)
    const message = await refusal(site, { base: 'a'.repeat(40) })
    expect(message).toContain(`Commit ${'a'.repeat(40)} is not in`)
  })

  it('a release that does not exist, or a repository without releases', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    expect(await refusal(site, { version: '9.9.9' })).toContain('Release v9.9.9 was not found')

    const empty = await fixture()
    initRepository(empty)
    await commitFiles(empty, { 'a.txt': 'a\n' }, 'no tags')
    expect(await refusal(site, { repository: empty })).toContain('has no release tags')
  })

  it('a folder that is not the root of the site', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await mkdir(join(site, 'src'), { recursive: true })
    await expect(updateSite({ cwd: join(site, 'src') })).rejects.toThrow(
      'from the root of the site',
    )
    await expect(updateSite({ cwd: await fixture() })).rejects.toThrow('not a Git repository')
  })

  it('a record that is not JSON, and a detached HEAD', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await commitFiles(site, { [RECORD_FILE]: 'not json' }, 'break the record')
    expect(await refusal(site)).toContain('is not valid JSON')

    git(site, ['checkout', '-q', '--detach'])
    await expect(updateSite({ cwd: site })).rejects.toThrow('HEAD is detached')
  })

  it('accepts the starting commit on the command line for an older site', async () => {
    const upstream = await upstreamRepository()
    const site = await createSite(upstream)
    await rm(join(site, RECORD_FILE))
    await commitFiles(site, {}, 'an older site has no record')
    await releaseSecond(upstream)

    const result = await updateSite({
      cwd: site,
      repository: upstream,
      base: git(upstream, ['rev-parse', 'v0.1.0']),
    })
    expect(result).toMatchObject({ status: 'updated', firstUpdate: true })
  })
})

describe('where an update may fetch from', () => {
  it('normalises GitHub remotes and accepts https URLs and local folders', async () => {
    const dir = await fixture()
    expect(fetchSource('git@github.com:acme/site.git', dir)).toBe('https://github.com/acme/site')
    expect(fetchSource('https://user:secret@github.com/acme/site', dir)).toBe(
      'https://github.com/acme/site',
    )
    expect(fetchSource('https://git.example/acme/site.git', dir)).toBe(
      'https://git.example/acme/site.git',
    )
    expect(fetchSource(dir, dir)).toBe(dir)
  })

  it.each([
    'ext::sh -c "touch pwned"',
    '--upload-pack=touch pwned',
    '-u',
    'http://example.com/repo.git',
    'file:///etc',
    'https://example.com/ext::x',
    'no-such-folder',
  ])('refuses %s', async (value) => {
    expect(() => fetchSource(value, tmpdir())).toThrow(UpdateError)
  })
})

describe('command line', () => {
  it('reads a version and the options', () => {
    expect(parseUpdateArgs([])).toEqual({ dryRun: false, help: false })
    expect(
      parseUpdateArgs(['0.3.0', '--dry-run', '--base', 'abc', '--repository', 'https://x.test/r']),
    ).toEqual({
      version: '0.3.0',
      dryRun: true,
      help: false,
      base: 'abc',
      repository: 'https://x.test/r',
    })
    expect(parseUpdateArgs(['v1.2.3', '--help'])).toMatchObject({ version: 'v1.2.3', help: true })
  })

  it.each([
    [['--force'], 'Unknown option'],
    [['latest'], 'is not a version'],
    [['0.1.0', '0.2.0'], 'Only one version'],
    [['--base'], 'Missing value for --base'],
    [['--repository', '--dry-run'], 'Missing value for --repository'],
  ])('rejects %j', (argv, message) => {
    expect(() => parseUpdateArgs(argv)).toThrow(message)
  })

  it('tells what to do after a merge, and warns about the database', () => {
    const text = describeUpdate({
      status: 'updated',
      version: '0.2.0',
      from: '0.1.0',
      previousHead: '0123456789abcdef0123456789abcdef01234567',
      conflicts: [],
      firstUpdate: true,
      changes: '',
      marks: { security: false, migrations: true, breaking: true },
    })
    expect(text).toContain('Merged kansoCMS 0.1.0 -> 0.2.0. Nothing is deployed yet.')
    expect(text).toContain('read CHANGELOG.md first')
    expect(text).toContain('this update changes the production database')
    expect(text).toContain('git reset --hard 0123456789ab')
    expect(text.indexOf('pnpm db:migrate')).toBeLessThan(text.indexOf('pnpm run deploy'))
  })
})
