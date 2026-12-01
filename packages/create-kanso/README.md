# create-kanso

Create a kansoCMS site from the [upstream repository](https://github.com/silverzzzzz/kansoCMS).
Requires Node.js 26+. The CLI runs from any package manager; the generated project is a pnpm
workspace and needs pnpm 12 or later (`npm install -g pnpm`).
The CLI has no runtime dependencies and runs directly as JavaScript.

```sh
npm create kanso@latest my-site
# or
pnpm create kanso my-site
```

The npm package must be published before these commands are available. From this checkout:

```sh
node packages/create-kanso/bin/create-kanso.mjs my-site --yes
node packages/create-kanso/bin/create-kanso.mjs ../my-site --yes --from .
node packages/create-kanso/bin/create-kanso.mjs my-site --yes --from /path/to/kansoCMS-main.tar.gz
```

## Options

| Option | Default | Purpose |
| --- | --- | --- |
| `[dir]` | `my-site` | Target directory |
| `--site-url <url>` | `https://example.com` | Absolute HTTP(S) site URL |
| `--name <name>` | Derived from directory | Worker and root package name |
| `--d1 <name>` | Worker name | D1 database name |
| `--r2 <name>` | `<name>-media` | R2 bucket name |
| `--ref <git-ref>` | `main` | Upstream branch, tag or commit |
| `--from <path>` | GitHub download | Local checkout or `.tar.gz` archive |
| `--force` | Off | Overwrite matching files; retain unrelated existing files |
| `--no-git` | Off | Skip Git initialization |
| `--yes` | Off | Use defaults without prompts |
| `--help` | | Print usage |
| `--version` | | Print version |

The directory and site URL are prompted only when stdin and stdout are terminals and `--yes`
is absent. Supplied values are the prompt defaults. Worker names must match
`^[a-z0-9][a-z0-9-]{0,62}$`. Directory names are lowercased, invalid characters become hyphens,
and repeated/edge hyphens are removed. Use `--name` if no valid name remains or it is too long.
Unknown flags, invalid values and nonempty targets without `--force` exit with code 1.

## Generated project

The entire workspace is included: CMS server and admin, shared/core/SEO packages, CLI source,
themes, Astro example, architecture notes, tests, E2E configuration and GitHub Actions.
Only `docs/tasks/` is omitted from the upstream archive. Workspace directories remain intact so
the lockfile and CI can use `pnpm install --frozen-lockfile`.

Local checkout copies additionally omit `node_modules/`, `.git/`, `dist/`, `.wrangler/`, `.astro/`,
`apps/server/public/_admin/`, `test-results/`, `playwright-report/`, `*.tsbuildinfo`, `.dev.vars`,
`.dev.vars.*` (except `.dev.vars.example`) and `.env`. Symlinks are skipped in local sources;
archive links and extended headers are skipped. Source and target directories must not overlap.
Unsafe archive paths and destination symlinks are rejected, including with `--force`.

The CLI changes only deployment identifiers in `apps/server/wrangler.jsonc`, the two migration
scripts in `apps/server/package.json`, and the root package name, then replaces the root README.
JSONC comments and the local-only `preview_database_id` are preserved. Missing rewrite patterns produce
warnings and a final list of files to edit manually. Other code identifiers stay unchanged.

The CLI also writes `kanso-upstream.json`, the record of where the copy came from: the
repository, the ref that was asked for, the commit (read from the archive's header, or from Git
when `--from` is a checkout), whether that checkout had uncommitted changes, the kansoCMS version
and the date. The commit is `null` when the source does not say which commit it is, such as a
plain folder. Only GitHub URLs are recorded, without credentials; any other origin is recorded
as the upstream repository.

Git is initialized without a commit unless `--no-git` is given, Git is unavailable, or the target
is already inside a repository. The CLI never runs pnpm, Wrangler or Cloudflare commands.

## Updating a site

A generated project carries this package, and its root script `pnpm kanso:update` runs
`bin/kanso-update.mjs`:

```sh
pnpm kanso:update --dry-run    # name the release and how much changed; change nothing
pnpm kanso:update              # merge the newest release
pnpm kanso:update 0.3.0        # merge a given release
```

| Option | Default | Purpose |
| --- | --- | --- |
| `[version]` | Newest release tag | Release to merge, such as `0.3.0` |
| `--dry-run` | Off | Report only |
| `--base <commit>` | `commit` in `kanso-upstream.json` | kansoCMS commit the site was copied from |
| `--repository <url>` | `repository` in `kanso-upstream.json` | Where to fetch kansoCMS from: a GitHub remote, another `https://` URL or a local folder |

The command needs a branch with everything committed. It fetches the default branch and the
tags named `vX.Y.Z` into `refs/kanso/*`, so the site's own branches, tags and remotes stay as
they are. A site is a copy without shared history: on the first run the command records the
commit from `kanso-upstream.json` as a merge parent (`git merge -s ours`, the files do not
change), and from then on Git knows what the site already contains and each update is an
ordinary three-way merge. The site's `README.md` always wins, and `docs/tasks/` stays out unless
the site has task boards of its own.

When the site and the release changed the same lines, the merge is left open, the files are
listed and the exit code is 1: resolve them, `git add` and `git commit`, or cancel with
`git merge --abort`. Otherwise the merge is committed as `Update kansoCMS to vX.Y.Z` and the
command prints the next steps. It never runs pnpm, Wrangler or Cloudflare commands either.

## Next steps

For the default names of a `my-site` project:

```sh
cd my-site
pnpm install
pnpm db:migrate:local
pnpm dev
```

Open `http://localhost:5174/_admin/setup` to create your local admin account.
For production, set `vars.SITE_URL` in `apps/server/wrangler.jsonc` to your real domain, then:

```sh
pnpm run deploy    # the first deploy creates the D1 database my-site and the R2 bucket my-site-media
pnpm db:migrate
pnpm setup:token --url https://your-domain
```

A deploy connects to an existing D1 database or R2 bucket of the same name, so keep the names
unique in your account. Open the link printed by `pnpm setup:token` on your real domain to create
the production admin account. Later updates run `pnpm db:migrate` before `pnpm run deploy`.
See the generated `docs/deploy.md` for the full deployment guide.
