import { compareVersions } from '@kanso/shared'
import manifest from '../../../releases.json' with { type: 'json' }

/**
 * The release list this build was made from. Upstream adds an entry for every
 * release; a site created with `create-kanso` carries the copy of the release
 * it was created from and receives newer entries when it takes in an update.
 */
export const bundledReleases = manifest.releases

/** The version of kansoCMS this Worker runs: the newest entry of the bundled list. */
export const KANSO_VERSION: string = bundledReleases
  .map((release) => release.version)
  .reduce((newest, version) => (compareVersions(version, newest) > 0 ? version : newest), '0.0.0')
