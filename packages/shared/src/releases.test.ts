import { describe, expect, it } from 'vitest'
import {
  compareVersions,
  newerReleases,
  RELEASES_KEPT,
  type Release,
  releaseManifestSchema,
  releaseSchema,
  sortReleases,
  updateStateSchema,
} from './releases.ts'

function release(version: string, extra: Partial<Release> = {}): Release {
  return releaseSchema.parse({ version, date: '2026-12-01', ...extra })
}

describe('versions', () => {
  it('compares the three numbers as numbers', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0)
    expect(compareVersions('0.1.2', '0.1.10')).toBeLessThan(0)
    expect(compareVersions('2.3.4', '2.3.4')).toBe(0)
  })

  it('accepts only plain x.y.z', () => {
    for (const version of ['0.1.0', '10.20.30', '1.0.0']) {
      expect(releaseSchema.safeParse({ version, date: '2026-12-01' }).success, version).toBe(true)
    }
    for (const version of ['1.0', 'v1.0.0', '1.0.0-beta.1', '01.0.0', '1.0.0 ', '1.0.0/../x', '']) {
      expect(releaseSchema.safeParse({ version, date: '2026-12-01' }).success, version).toBe(false)
    }
  })
})

describe('release entries', () => {
  it('fills the flags and the summary, and drops unknown keys', () => {
    const parsed = releaseSchema.parse({
      version: '0.2.0',
      date: '2026-12-10',
      url: 'https://example.com/evil',
    })
    expect(parsed).toEqual({
      version: '0.2.0',
      date: '2026-12-10',
      summary: '',
      security: false,
      migrations: false,
      breaking: false,
    })
  })

  it('rejects a long summary, a malformed date and non-boolean flags', () => {
    const base = { version: '0.2.0', date: '2026-12-10' }
    expect(releaseSchema.safeParse({ ...base, summary: 'x'.repeat(201) }).success).toBe(false)
    expect(releaseSchema.safeParse({ ...base, date: '2026/12/10' }).success).toBe(false)
    expect(releaseSchema.safeParse({ ...base, security: 'yes' }).success).toBe(false)
  })

  it('needs a releases array', () => {
    expect(releaseManifestSchema.safeParse({}).success).toBe(false)
    expect(releaseManifestSchema.safeParse({ releases: 'none' }).success).toBe(false)
    expect(releaseManifestSchema.parse({ releases: [] })).toEqual({ releases: [] })
  })
})

describe('sorting and filtering', () => {
  it('sorts newest first and keeps the first entry of a repeated version', () => {
    const sorted = sortReleases([
      release('0.2.0', { summary: 'first' }),
      release('0.10.0'),
      release('0.2.0', { summary: 'second' }),
      release('0.9.1'),
    ])
    expect(sorted.map((item) => item.version)).toEqual(['0.10.0', '0.9.1', '0.2.0'])
    expect(sorted[2]?.summary).toBe('first')
  })

  it('returns only the releases after the current version', () => {
    const all = [release('0.3.0'), release('0.1.0'), release('0.2.0'), release('0.2.1')]
    expect(newerReleases(all, '0.2.0').map((item) => item.version)).toEqual(['0.3.0', '0.2.1'])
    expect(newerReleases(all, '0.3.0')).toEqual([])
    expect(newerReleases(all, '1.0.0')).toEqual([])
  })

  it('keeps the newest entries of a very long list', () => {
    const many = Array.from({ length: RELEASES_KEPT + 20 }, (_, index) => release(`1.${index}.0`))
    const newer = newerReleases(many, '0.1.0')
    expect(newer).toHaveLength(RELEASES_KEPT)
    expect(newer[0]?.version).toBe(`1.${RELEASES_KEPT + 19}.0`)
  })
})

describe('update state', () => {
  it('starts empty', () => {
    expect(updateStateSchema.parse({})).toEqual({
      checkedAt: null,
      attemptedAt: null,
      error: null,
      releases: [],
    })
  })

  it('rejects an unknown error code', () => {
    expect(updateStateSchema.safeParse({ error: 'boom' }).success).toBe(false)
  })
})
