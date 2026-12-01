import { readFileSync } from 'node:fs'
import { RELEASES_KEPT, releaseManifestSchema, sortReleases } from '@kanso/shared'
import { describe, expect, it } from 'vitest'
import { bundledReleases, KANSO_VERSION } from './release.ts'

function rootFile(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8')
}

describe('releases.json', () => {
  const manifest: unknown = JSON.parse(rootFile('releases.json'))

  it('is valid, newest first, without repeated versions', () => {
    const parsed = releaseManifestSchema.parse(manifest)
    // Nothing is filled in or dropped: the file is written out in full.
    expect(parsed).toEqual(manifest)
    expect(parsed.releases).toEqual(sortReleases(parsed.releases))
    expect(parsed.releases.length).toBeGreaterThan(0)
    expect(parsed.releases.length).toBeLessThanOrEqual(RELEASES_KEPT)
    expect(parsed.releases).toEqual(bundledReleases)
  })

  it('gives the running version', () => {
    expect(KANSO_VERSION).toBe(bundledReleases[0]?.version)
  })

  it('has a changelog section for every release', () => {
    const headings = new Set(
      [...rootFile('CHANGELOG.md').matchAll(/^## v(\d+\.\d+\.\d+)$/gm)].map((match) => match[1]),
    )
    for (const release of bundledReleases) {
      expect(headings.has(release.version), `CHANGELOG.md lacks "## v${release.version}"`).toBe(
        true,
      )
    }
  })

  it('is the only place a release changes the version', () => {
    // create-kanso rewrites the `name` line of the root package.json. If a release changed
    // the `version` line next to it, every site would hit a conflict when it merges that
    // release, so the root package stays at 0.0.0. (A site may number its own package.)
    const root = JSON.parse(rootFile('package.json')) as { name: string; version?: string }
    if (root.name === 'kanso-cms') expect(root.version).toBe('0.0.0')
  })
})
