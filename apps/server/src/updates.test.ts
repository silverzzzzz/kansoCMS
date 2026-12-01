import { SETTINGS_KEYS, type UpdateState, updateStateSchema } from '@kanso/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { KANSO_VERSION } from './release.ts'
import { runDaily, runUpdateCheck, UPDATE_CHECK_SPREAD_MS } from './scheduled.ts'
import { createTestApp, type TestApp } from './testing.ts'
import { checkForUpdates, readUpdateState, updateSource, updateView } from './updates.ts'

const REPOSITORY = 'example/kanso'
const MANIFEST_URL = 'https://raw.githubusercontent.com/example/kanso/HEAD/releases.json'
const [major = 0, minor = 0] = KANSO_VERSION.split('.').map(Number)
/** Versions after the one under test, so the tests survive every release. */
const NEXT = `${major}.${minor + 1}.0`
const LATER = `${major + 1}.0.0`
const NOW = new Date('2026-12-02T18:03:00.000Z')

function entry(version: string, extra: Record<string, unknown> = {}) {
  return { version, date: '2026-12-02', summary: `${version} の要点`, ...extra }
}

/** A fetcher that answers every request with the same reply. */
function respond(body: unknown, init: ResponseInit = {}) {
  return vi.fn<typeof fetch>(
    async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status: 200,
        ...init,
      }),
  )
}

describe('update source', () => {
  it('reads the release list of the configured GitHub repository', () => {
    expect(updateSource({ UPDATE_REPOSITORY: ' example/kanso ' })).toEqual({
      repository: REPOSITORY,
      manifestUrl: MANIFEST_URL,
    })
    expect(updateSource({ UPDATE_REPOSITORY: 'silverzzzzz/kansoCMS' })?.manifestUrl).toBe(
      'https://raw.githubusercontent.com/silverzzzzz/kansoCMS/HEAD/releases.json',
    )
  })

  it('is off for an empty, missing or malformed value', () => {
    for (const value of [
      '',
      '   ',
      'kanso',
      'a/b/c',
      'https://github.com/example/kanso',
      'example/..',
      'example/.',
      '-example/kanso',
      'exa mple/kanso',
      'example/kanso?x=1',
      'example/kanso#x',
      '../kanso',
    ]) {
      expect(updateSource({ UPDATE_REPOSITORY: value }), value).toBeNull()
    }
    expect(updateSource({})).toBeNull()
  })
})

describe('update check', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp({ UPDATE_REPOSITORY: REPOSITORY })
  })

  afterEach(() => {
    test.close()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('stores the releases newer than this build, newest first', async () => {
    const fetcher = respond({
      releases: [
        entry(NEXT),
        entry(KANSO_VERSION),
        entry(LATER, { security: true }),
        entry('0.0.1'),
      ],
    })

    test.resetQueries()
    const state = await checkForUpdates(test.kanso, test.env, { fetcher, now: NOW })

    expect(state?.releases.map((release) => release.version)).toEqual([LATER, NEXT])
    expect(state).toMatchObject({
      checkedAt: NOW.toISOString(),
      attemptedAt: NOW.toISOString(),
      error: null,
    })
    expect(state?.releases[0]).toEqual({
      version: LATER,
      date: '2026-12-02',
      summary: `${LATER} の要点`,
      security: true,
      migrations: false,
      breaking: false,
    })
    // One write; the daily job stays far below the 50 queries of Workers Free.
    expect(test.queries()).toBe(1)
    expect(await readUpdateState(test.kanso)).toEqual(state)
  })

  it('sends one plain GET with nothing about the site or the visitor', async () => {
    const fetcher = respond({ releases: [] })
    await checkForUpdates(test.kanso, test.env, { fetcher, now: NOW })

    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0] ?? []
    expect(url).toBe(MANIFEST_URL)
    expect(init?.method).toBeUndefined()
    expect(init?.body).toBeUndefined()
    expect(init?.redirect).toBe('manual')
    expect(init?.headers).toEqual({
      accept: 'application/json, text/plain',
      'user-agent': 'kansoCMS-update-check',
    })
  })

  it('makes no request and stores nothing when checks are off', async () => {
    const off = createTestApp()
    try {
      const fetcher = respond({ releases: [entry(NEXT)] })
      off.resetQueries()
      expect(await checkForUpdates(off.kanso, off.env, { fetcher })).toBeNull()
      expect(fetcher).not.toHaveBeenCalled()
      expect(off.queries()).toBe(0)
    } finally {
      off.close()
    }
  })

  it('skips entries it cannot read and keeps the rest', async () => {
    const fetcher = respond({
      releases: [
        entry(NEXT),
        entry(`${LATER}-beta.1`),
        { version: LATER },
        'not an entry',
        entry(LATER, { summary: 'x'.repeat(500) }),
      ],
    })
    const state = await checkForUpdates(test.kanso, test.env, { fetcher, now: NOW })
    expect(state?.error).toBeNull()
    expect(state?.releases.map((release) => release.version)).toEqual([NEXT])
  })

  it('never stores a link or markup key from the reply', async () => {
    const fetcher = respond({
      releases: [entry(NEXT, { url: 'https://evil.example/', notesUrl: 'javascript:alert(1)' })],
    })
    const state = await checkForUpdates(test.kanso, test.env, { fetcher, now: NOW })
    expect(Object.keys(state?.releases[0] ?? {}).sort()).toEqual([
      'breaking',
      'date',
      'migrations',
      'security',
      'summary',
      'version',
    ])
    const view = updateView(state as UpdateState, test.env)
    expect(view.releases[0]?.notesUrl).toBe(
      `https://github.com/example/kanso/blob/HEAD/CHANGELOG.md#v${NEXT.replaceAll('.', '')}`,
    )
  })

  describe('when a check fails', () => {
    const earlier = new Date('2026-12-01T18:01:00.000Z')

    beforeEach(async () => {
      await checkForUpdates(test.kanso, test.env, {
        fetcher: respond({ releases: [entry(NEXT)] }),
        now: earlier,
      })
    })

    async function failWith(fetcher: typeof fetch) {
      test.resetQueries()
      const state = await checkForUpdates(test.kanso, test.env, { fetcher, now: NOW })
      // Read the previous result, then write it back with the failure.
      expect(test.queries()).toBe(2)
      expect(state?.checkedAt).toBe(earlier.toISOString())
      expect(state?.attemptedAt).toBe(NOW.toISOString())
      expect(state?.releases.map((release) => release.version)).toEqual([NEXT])
      return state?.error
    }

    it('keeps the last result after a network error', async () => {
      const fetcher = vi.fn<typeof fetch>(async () => {
        throw new TypeError('fetch failed')
      })
      expect(await failWith(fetcher)).toBe('network')
    })

    it('keeps the last result after a rate limit, a missing file or a redirect', async () => {
      for (const status of [429, 404, 500]) {
        expect(await failWith(respond('', { status })), String(status)).toBe('http')
      }
      const redirect = vi.fn<typeof fetch>(
        async () =>
          new Response(null, { status: 301, headers: { location: 'https://evil.example/' } }),
      )
      expect(await failWith(redirect)).toBe('http')
      expect(redirect).toHaveBeenCalledTimes(1)
    })

    it('keeps the last result when the reply is not a release list', async () => {
      for (const body of ['<html>', '{}', '{"releases":{}}', '[]', 'null']) {
        expect(await failWith(respond(body)), body).toBe('invalid')
      }
      expect(await failWith(respond({ releases: [{ version: 'x' }, 'y'] }))).toBe('invalid')
    })

    it('refuses a reply that says it is too large, without reading it', async () => {
      const read = vi.fn()
      const fetcher = vi.fn<typeof fetch>(async () => {
        const response = new Response('{}', { headers: { 'content-length': '70000' } })
        Object.defineProperty(response, 'body', { get: read })
        return response
      })
      expect(await failWith(fetcher)).toBe('too_large')
      expect(read).not.toHaveBeenCalled()
    })

    it('stops reading a reply that grows past the limit', async () => {
      let sent = 0
      const fetcher = vi.fn<typeof fetch>(async () => {
        const body = new ReadableStream<Uint8Array>({
          pull(controller) {
            sent += 1
            controller.enqueue(new Uint8Array(16 * 1024).fill(0x20))
          },
        })
        return new Response(body)
      })
      expect(await failWith(fetcher)).toBe('too_large')
      // 64 KB allowed: the fifth 16 KB chunk is the last one asked for.
      expect(sent).toBeLessThanOrEqual(6)
    })

    it('records success again once a check works', async () => {
      await failWith(respond('', { status: 429 }))
      const state = await checkForUpdates(test.kanso, test.env, {
        fetcher: respond({ releases: [entry(NEXT), entry(LATER)] }),
        now: new Date('2026-12-03T18:02:00.000Z'),
      })
      expect(state).toMatchObject({ error: null, checkedAt: '2026-12-03T18:02:00.000Z' })
      expect(state?.releases).toHaveLength(2)
    })
  })

  it('treats a stored result it cannot read as never checked', async () => {
    await test.kanso.settings.set(SETTINGS_KEYS.updates, z.unknown(), {
      error: 'from-a-later-version',
    })
    expect(await readUpdateState(test.kanso)).toEqual(updateStateSchema.parse({}))
  })
})

describe('update view', () => {
  const state: UpdateState = updateStateSchema.parse({
    checkedAt: NOW.toISOString(),
    attemptedAt: NOW.toISOString(),
    releases: [
      entry(LATER, { migrations: true }),
      entry(NEXT, { breaking: true }),
      // Left over from a check made by an older build of this site.
      entry(KANSO_VERSION, { security: true }),
    ],
  })

  it('shows what is newer than the running version, with links built here', () => {
    const view = updateView(state, { UPDATE_REPOSITORY: REPOSITORY })
    expect(view).toMatchObject({
      current: KANSO_VERSION,
      repository: REPOSITORY,
      checkedAt: NOW.toISOString(),
      failed: false,
      security: false,
      migrations: true,
      breaking: true,
    })
    expect(view.releases.map((release) => release.version)).toEqual([LATER, NEXT])
    expect(view.guideUrl).toBe(
      'https://github.com/example/kanso/blob/HEAD/docs/deploy.md#%E6%9B%B4%E6%96%B0%E3%81%99%E3%82%8B%E3%81%A8%E3%81%8D',
    )
  })

  it('marks a failed check and still shows the last result', () => {
    const view = updateView({ ...state, error: 'http' }, { UPDATE_REPOSITORY: REPOSITORY })
    expect(view.failed).toBe(true)
    expect(view.releases).toHaveLength(2)
  })

  it('shows nothing but the running version when checks are off', () => {
    expect(updateView(state, { UPDATE_REPOSITORY: '' })).toEqual({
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
    })
  })
})

describe('daily update check', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('waits a random time, then checks', async () => {
    const test = createTestApp({ UPDATE_REPOSITORY: REPOSITORY })
    try {
      const fetcher = respond({ releases: [entry(NEXT)] })
      vi.stubGlobal('fetch', fetcher)
      const order: string[] = []
      fetcher.mockImplementationOnce(async () => {
        order.push('fetch')
        return new Response(JSON.stringify({ releases: [entry(NEXT)] }))
      })
      const wait = vi.fn(async (_ms: number) => {
        order.push('wait')
      })

      const state = await runUpdateCheck(test.env, { wait })

      expect(order).toEqual(['wait', 'fetch'])
      const ms = wait.mock.calls[0]?.[0] ?? -1
      expect(ms).toBeGreaterThanOrEqual(0)
      expect(ms).toBeLessThan(UPDATE_CHECK_SPREAD_MS)
      expect(state?.releases.map((release) => release.version)).toEqual([NEXT])
    } finally {
      test.close()
    }
  })

  it('neither waits nor asks when checks are off', async () => {
    const test = createTestApp()
    try {
      const fetcher = respond({ releases: [] })
      vi.stubGlobal('fetch', fetcher)
      const wait = vi.fn(async () => undefined)
      expect(await runUpdateCheck(test.env, { wait })).toBeNull()
      expect(wait).not.toHaveBeenCalled()
      expect(fetcher).not.toHaveBeenCalled()
    } finally {
      test.close()
    }
  })

  it('does not let a failing check stop or fail the daily run', async () => {
    const test = createTestApp({ UPDATE_REPOSITORY: REPOSITORY })
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('fetch failed')
        }),
      )
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      await runDaily(test.env, NOW, { wait: async () => undefined })
      expect((await readUpdateState(test.kanso)).error).toBe('network')
      // The backup still ran.
      expect([...test.objects.keys()].some((key) => key.startsWith('backups/'))).toBe(true)
    } finally {
      test.close()
    }
  })
})
