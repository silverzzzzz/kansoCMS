import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KANSO_VERSION } from '../release.ts'
import { createTestApp, type TestApp } from '../testing.ts'

const [major = 0, minor = 0] = KANSO_VERSION.split('.').map(Number)
const NEXT = `${major}.${minor + 1}.0`

function stubReleases(versions: string[]) {
  const fetcher = vi.fn<typeof fetch>(
    async () =>
      new Response(
        JSON.stringify({
          releases: versions.map((version) => ({ version, date: '2026-12-02', security: true })),
        }),
      ),
  )
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

describe('updates API', () => {
  let test: TestApp

  beforeEach(() => {
    test = createTestApp({ UPDATE_REPOSITORY: 'example/kanso' })
  })

  afterEach(() => {
    test.close()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('is for administrator sessions only', async () => {
    expect((await test.request('/api/v1/updates')).status).toBe(401)

    const key = await test.kanso.auth.createApiKey({ name: 'ci', scope: 'write' })
    const headers = { 'x-api-key': key.key }
    expect((await test.request('/api/v1/updates', { headers })).status).toBe(403)
    expect((await test.request('/api/v1/updates/check', { method: 'POST', headers })).status).toBe(
      403,
    )

    await test.signIn({ role: 'editor' })
    expect((await test.request('/api/v1/updates')).status).toBe(403)
    expect((await test.request('/api/v1/updates/check', { method: 'POST' })).status).toBe(403)
  })

  it('does not tell the version to anyone who is not signed in', async () => {
    const health = await test.request('/api/v1/health')
    expect(await health.json()).toEqual({ ok: true, site: 'kansoCMS' })
  })

  it('shows the running version before any check, without a request', async () => {
    const fetcher = stubReleases([NEXT])
    await test.signIn()

    const response = await test.request('/api/v1/updates')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      current: KANSO_VERSION,
      repository: 'example/kanso',
      checkedAt: null,
      attemptedAt: null,
      failed: false,
      releases: [],
      security: false,
      migrations: false,
      breaking: false,
      guideUrl:
        'https://github.com/example/kanso/blob/HEAD/docs/deploy.md#%E6%9B%B4%E6%96%B0%E3%81%99%E3%82%8B%E3%81%A8%E3%81%8D',
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('checks on request, at most once a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T09:00:00Z') })
    const fetcher = stubReleases([NEXT])
    await test.signIn()

    const first = await test.request('/api/v1/updates/check', { method: 'POST' })
    expect(first.status).toBe(200)
    const view = (await first.json()) as {
      releases: { version: string; notesUrl: string }[]
      security: boolean
      checkedAt: string
    }
    expect(view.releases.map((release) => release.version)).toEqual([NEXT])
    expect(view.security).toBe(true)
    expect(view.checkedAt).toBe('2026-12-02T09:00:00.000Z')
    expect(fetcher).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-12-02T09:00:30Z'))
    const again = await test.request('/api/v1/updates/check', { method: 'POST' })
    expect(((await again.json()) as typeof view).releases).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-12-02T09:01:01Z'))
    await test.request('/api/v1/updates/check', { method: 'POST' })
    expect(fetcher).toHaveBeenCalledTimes(2)

    // What a later GET shows is the stored result.
    const stored = (await (await test.request('/api/v1/updates')).json()) as typeof view
    expect(stored.releases.map((release) => release.version)).toEqual([NEXT])
  })

  it('refuses a cross-site request to check', async () => {
    const fetcher = stubReleases([NEXT])
    await test.signIn()
    const response = await test.request('/api/v1/updates/check', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' },
    })
    expect(response.status).toBe(403)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('makes no request when checks are off', async () => {
    const off = createTestApp()
    try {
      const fetcher = stubReleases([NEXT])
      await off.signIn()
      const response = await off.request('/api/v1/updates/check', { method: 'POST' })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ repository: null, releases: [] })
      expect(fetcher).not.toHaveBeenCalled()
    } finally {
      off.close()
    }
  })
})
