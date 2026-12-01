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

  it('matches the version in the root package.json upstream', () => {
    const root = JSON.parse(rootFile('package.json')) as { name: string; version: string }
    // A site created with create-kanso renames the root package and may number it as it likes.
    if (root.name === 'kanso-cms') expect(root.version).toBe(KANSO_VERSION)
  })
})
