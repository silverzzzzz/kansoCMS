import { KansoError } from '@kanso/core'
import {
  absoluteUrl,
  buildBreadcrumb,
  buildCollectionPage,
  buildOrganization,
  buildWebSite,
} from '@kanso/seo'
import { GONE_STATUS, POSTS_PER_PAGE, SEARCH_PER_PAGE, SESSION_COOKIE } from '@kanso/shared'
import { type Context, Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { raw } from 'hono/html'
import type { AppEnv } from '../env.ts'
import { parseBody } from '../forms/body.ts'
import { bookingPost } from '../forms/booking.ts'
import { isFormError, submitForm } from '../forms/submit.ts'
import { resolveMessages } from '../i18n.ts'
import { siteCache } from '../middleware/cache.ts'
import { pageviews } from '../middleware/pageviews.ts'
import { bookingPage, cancelBooking } from './booking-page.tsx'
import { prepareCalendars } from './calendar.tsx'
import { loadSiteContext, type SiteRequestContext } from './context.ts'
import { feedResponse, robotsResponse, sitemapResponse } from './feeds.ts'
import { draftValues, type FormState, formSlugsIn, prepareForms } from './forms.tsx'
import { withResponsiveImages } from './images.tsx'
import { preview } from './preview.tsx'
import { renderPage, renderPost } from './render.tsx'
import { SearchResults } from './search.tsx'
import { prepareSections, SectionsBody } from './sections.tsx'

type PostType = Awaited<ReturnType<AppEnv['Variables']['kanso']['postTypes']['get']>>
type ArchiveTerm = { kind: 'category' | 'tag'; id: number; slug: string; name: string }
type Page = NonNullable<
  Awaited<ReturnType<AppEnv['Variables']['kanso']['pages']['findPublishedByPath']>>
>
type Post = NonNullable<Awaited<ReturnType<AppEnv['Variables']['kanso']['posts']['findPublished']>>>
type ContentResolution =
  | { kind: 'page'; page: Page }
  | { kind: 'post'; post: Post; type: PostType }
  | { kind: 'route'; type: PostType; segments: string[] }

export const site = new Hono<AppEnv>()

site.route('/preview', preview)
// Order matters: pageviews wraps the cache so that cached responses count too.
site.use('*', pageviews)
site.use('*', siteCache)

site.get('/sitemap.xml', sitemapResponse)
site.get('/robots.txt', robotsResponse)

/**
 * Maintenance mode: every public GET/HEAD below this middleware returns 503
 * with a themed page. Preview routes (mounted above), robots.txt and
 * sitemap.xml stay reachable so crawlers keep sane signals; signed-in staff
 * bypass to keep working. No Retry-After — the return time is unknown.
 */
site.use(
  '*',
  createMiddleware<AppEnv>(async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next()
    const settings = await c.var.kanso.settings.site()
    if (!settings.maintenance) return next()
    const token = getCookie(c, SESSION_COOKIE)
    if (token && (await c.var.kanso.auth.getSessionUser(token))) return next()

    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    const meta = ctx.meta({ title: ctx.site.name, path: c.req.path, noindex: true })
    return c.html(
      <ctx.theme.Layout
        meta={meta}
        nav={ctx.nav}
        search={ctx.search}
        themeSettings={ctx.themeSettings}
        extras={ctx.siteExtras}
        chrome="minimal"
      >
        <section class="page">
          <h1>{ctx.messages.maintenance.title}</h1>
          <p>{settings.maintenanceMessage || ctx.messages.maintenance.body}</p>
        </section>
      </ctx.theme.Layout>,
      503,
    )
  }),
)

site.get('/', async (c) => {
  const [ctx, home] = await Promise.all([
    loadSiteContext(c.var.kanso, c.env.SITE_URL),
    c.var.kanso.pages.findPublishedByPath('home'),
  ])
  if (home) return renderPage(c, home, { ctx })

  const type = ctx.homePostTypeSlug
    ? await c.var.kanso.postTypes.findBySlug(ctx.homePostTypeSlug)
    : null
  if (type) return renderArchive(c, ctx, type, '/', undefined, true)

  const meta = ctx.meta({ title: null, path: '/' })
  const jsonLd = [buildOrganization(ctx.site), buildWebSite(ctx.site)]
  const m = ctx.messages
  return c.html(
    <ctx.theme.Layout
      meta={meta}
      jsonLd={jsonLd}
      nav={ctx.nav}
      search={ctx.search}
      themeSettings={ctx.themeSettings}
      extras={ctx.siteExtras}
    >
      <section class="page">
        <h1>{ctx.site.name}</h1>
        <p>{m.home.running}</p>
        <p>
          {m.home.hintBefore}
          <code>home</code>
          {m.home.hintAfter}
        </p>
      </section>
    </ctx.theme.Layout>,
  )
})

site.post('/', (c) => handleFormPost(c, 'home'))

// A booking's own page (Phase 20); `_` keeps it apart from page paths.
site.get('/_booking/:token', (c) => bookingPage(c, c.req.param('token')))
site.post('/_booking/:token', (c) => cancelBooking(c, c.req.param('token')))

site.get('/search', async (c) => {
  const rawQuery = (c.req.query('q') ?? '').trim()
  const q = rawQuery.length > 0 && rawQuery.length <= 100 ? rawQuery : ''
  const rawPage = Number(c.req.query('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
  const result = q ? await c.var.kanso.search.search({ q, page, perPage: SEARCH_PER_PAGE }) : null
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / SEARCH_PER_PAGE))
  if (result && result.total > 0 && page > totalPages) return notFound(c)
  return c.html(
    <SearchResults ctx={ctx} q={q} page={page} totalPages={totalPages} result={result} />,
  )
})

site.get('/:path{.+}', async (c) => {
  const rawPath = c.req.param('path')
  const path = rawPath.replace(/\/+$/, '')
  if (path !== rawPath) {
    const url = new URL(c.req.url)
    url.pathname = `/${path}`
    return c.redirect(url.toString(), 301)
  }

  const resolved = await resolveContent(c, path)
  if (!resolved) return missing(c, path)
  if (resolved.kind === 'page') return renderPage(c, resolved.page)
  if (resolved.kind === 'post') return renderPost(c, resolved.post, resolved.type)

  const { segments, type } = resolved

  if (segments.length === 1) {
    return renderArchive(
      c,
      await loadSiteContext(c.var.kanso, c.env.SITE_URL),
      type,
      `/${type.slug}`,
    )
  }
  if (segments.length === 2 && segments[1] === 'feed.xml') return feedResponse(c, type)
  if (segments.length === 3 && segments[1] === 'category') {
    const category = await c.var.kanso.taxonomies.findCategoryBySlug(type.id, segments[2] ?? '')
    if (!category) return missing(c, path)
    return renderArchive(
      c,
      await loadSiteContext(c.var.kanso, c.env.SITE_URL),
      type,
      `/${type.slug}/category/${category.slug}`,
      { kind: 'category', ...category },
    )
  }
  if (segments.length === 3 && segments[1] === 'tag') {
    const tag = await c.var.kanso.taxonomies.findTagBySlug(segments[2] ?? '')
    if (!tag) return missing(c, path)
    return renderArchive(
      c,
      await loadSiteContext(c.var.kanso, c.env.SITE_URL),
      type,
      `/${type.slug}/tag/${tag.slug}`,
      { kind: 'tag', ...tag },
    )
  }
  if (segments.length === 3 && segments[1] === 'author') {
    const author = await c.var.kanso.auth.findAuthorBySlug(segments[2] ?? '')
    if (!author) return missing(c, path)
    return renderAuthorArchive(c, await loadSiteContext(c.var.kanso, c.env.SITE_URL), type, author)
  }
  return missing(c, path)
})

site.post('/:path{.+}', (c) => handleFormPost(c, c.req.param('path').replace(/\/+$/, '')))

async function resolveContent(c: Context<AppEnv>, path: string): Promise<ContentResolution | null> {
  const page = await c.var.kanso.pages.findPublishedByPath(path)
  if (page) return { kind: 'page', page }

  const segments = path.split('/')
  const type = await c.var.kanso.postTypes.findBySlug(segments[0] ?? '')
  if (!type) return null
  if (segments.length === 2 && segments[1] !== 'feed.xml') {
    const post = await c.var.kanso.posts.findPublished(type.id, segments[1] ?? '')
    return post ? { kind: 'post', post, type } : null
  }
  return { kind: 'route', type, segments }
}

async function renderFormState(
  c: Context<AppEnv>,
  resolved: Extract<ContentResolution, { kind: 'page' | 'post' }>,
  form: FormState,
  status?: 409 | 422 | 429,
  ctx?: SiteRequestContext,
) {
  if (resolved.kind === 'page') {
    return renderPage(c, resolved.page, { form, status, ctx })
  }
  return renderPost(c, resolved.post, resolved.type, { form, status, ctx })
}

async function handleFormPost(c: Context<AppEnv>, path: string) {
  c.header('cache-control', 'no-store')
  const resolved = await resolveContent(c, path)
  if (!resolved || resolved.kind === 'route') return notFound(c)

  const raw = await parseBody(c.req.raw)
  const slug = typeof raw._form === 'string' ? raw._form : ''
  // A page rendered from sections hides its rich text body, forms included.
  const bodyHtml =
    resolved.kind === 'page'
      ? resolved.page.sectionsJson
        ? ''
        : resolved.page.bodyHtml
      : resolved.post.bodyHtml
  if (!formSlugsIn(bodyHtml).includes(slug)) return notFound(c)

  const form = await c.var.kanso.forms.findBySlug(slug)
  if (!form) return notFound(c)
  if (form.kind === 'booking') {
    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    const outcome = await bookingPost(c, form, raw, ctx)
    if ('redirectTo' in outcome) return c.redirect(outcome.redirectTo, 303)
    if (outcome.retryAfter !== undefined) {
      c.header('retry-after', String(Math.max(1, outcome.retryAfter)))
    }
    return renderFormState(c, resolved, { slug, booking: outcome.state }, outcome.status, ctx)
  }
  const { locale } = await c.var.kanso.settings.site()
  const messages = resolveMessages(locale)

  try {
    const result = await submitForm(c, form, raw, messages)
    if (result.redirectUrl) return c.redirect(result.redirectUrl, 303)
    return renderFormState(c, resolved, { slug, success: true })
  } catch (error) {
    if (!(error instanceof KansoError)) throw error
    const values = draftValues(form, raw)
    if (error.code === 'rate_limited') {
      const retryAfter = (error.details as { retryAfter?: number } | undefined)?.retryAfter
      if (retryAfter !== undefined) c.header('retry-after', String(Math.max(1, retryAfter)))
      const errors = [{ path: '', message: error.message }]
      return renderFormState(c, resolved, { slug, values, errors }, 429)
    }
    if (error.code !== 'validation') throw error
    const errors = Array.isArray(error.details)
      ? error.details.filter(isFormError)
      : [{ path: '', message: error.message }]
    return renderFormState(c, resolved, { slug, values, errors }, 422)
  }
}

function normalizedPage(c: Context<AppEnv>): number | Response {
  const url = new URL(c.req.url)
  if (!url.searchParams.has('page')) return 1
  const value = Number(url.searchParams.get('page'))
  if (Number.isInteger(value) && value >= 2) return value
  url.search = ''
  return c.redirect(url.toString(), 301)
}

function pagePath(basePath: string, page: number): string {
  return page === 1 ? basePath : `${basePath}?page=${page}`
}

async function renderArchive(
  c: Context<AppEnv>,
  ctx: SiteRequestContext,
  type: PostType,
  basePath: string,
  term?: ArchiveTerm,
  isHome = false,
) {
  const page = normalizedPage(c)
  if (page instanceof Response) return page
  const result = await c.var.kanso.posts.listPublished({
    postTypeId: type.id,
    page,
    perPage: POSTS_PER_PAGE,
    ...(term?.kind === 'category' ? { categoryId: term.id } : {}),
    ...(term?.kind === 'tag' ? { tagId: term.id } : {}),
  })
  const totalPages = Math.max(1, Math.ceil(result.total / POSTS_PER_PAGE))
  if (page > totalPages) return notFound(c)

  const heading =
    term?.kind === 'category'
      ? ctx.messages.archive.categoryHeading(term.name, type.name)
      : term?.kind === 'tag'
        ? ctx.messages.archive.tagHeading(term.name, type.name)
        : type.name
  const description = type.description ?? ctx.site.description ?? ''
  // Paginated pages canonicalise to themselves (`/?page=2`), including the home archive.
  const canonicalPath = pagePath(basePath, page)
  const feed = {
    href: absoluteUrl(ctx.origin, `/${type.slug}/feed.xml`),
    title: `${type.name} | ${ctx.site.name}`,
  }
  const meta = ctx.meta({
    title: heading,
    path: canonicalPath,
    description,
    // `/` keeps indexing even when its home post type's archives are noindexed.
    noindex: !isHome && type.noindex,
    prev: page > 1 ? absoluteUrl(ctx.origin, pagePath(basePath, page - 1)) : null,
    next: page < totalPages ? absoluteUrl(ctx.origin, pagePath(basePath, page + 1)) : null,
    feed,
  })
  const crumbs = [
    { name: ctx.site.name, url: `${ctx.origin}/` },
    { name: type.name, url: absoluteUrl(ctx.origin, `/${type.slug}`) },
  ]
  if (term) crumbs.push({ name: term.name, url: meta.canonical })
  const jsonLd = [
    buildOrganization(ctx.site),
    buildWebSite(ctx.site),
    buildCollectionPage(ctx.site, { url: meta.canonical, title: heading, description }),
    ...(isHome ? [] : [buildBreadcrumb(crumbs)]),
  ]

  return c.html(
    <ctx.theme.Layout
      meta={meta}
      jsonLd={jsonLd}
      nav={ctx.nav}
      search={ctx.search}
      themeSettings={ctx.themeSettings}
      extras={ctx.siteExtras}
    >
      <ctx.theme.PostList
        heading={heading}
        description={description}
        items={result.items.map((post) => ({
          ...post,
          href: `/${type.slug}/${post.slug}`,
        }))}
        pagination={{ page, totalPages, basePath }}
        formatDate={ctx.formatDate}
        messages={ctx.messages.pagination}
      />
    </ctx.theme.Layout>,
  )
}

type Author = NonNullable<
  Awaited<ReturnType<AppEnv['Variables']['kanso']['auth']['findAuthorBySlug']>>
>

/** `/{type}/author/{slug}` — profile header (avatar + bio) over the author's published posts. */
async function renderAuthorArchive(
  c: Context<AppEnv>,
  ctx: SiteRequestContext,
  type: PostType,
  author: Author,
) {
  const page = normalizedPage(c)
  if (page instanceof Response) return page
  const basePath = `/${type.slug}/author/${author.slug}`
  const result = await c.var.kanso.posts.listPublished({
    postTypeId: type.id,
    authorId: author.id,
    page,
    perPage: POSTS_PER_PAGE,
  })
  // An author without published posts here has no archive (not an empty, indexable page).
  if (result.total === 0) return notFound(c)
  const totalPages = Math.max(1, Math.ceil(result.total / POSTS_PER_PAGE))
  if (page > totalPages) return notFound(c)

  const heading = ctx.messages.archive.authorHeading(author.name, type.name)
  const canonicalPath = pagePath(basePath, page)
  const meta = ctx.meta({
    title: heading,
    path: canonicalPath,
    description: author.bio ?? type.description ?? ctx.site.description ?? '',
    noindex: type.noindex,
    prev: page > 1 ? absoluteUrl(ctx.origin, pagePath(basePath, page - 1)) : null,
    next: page < totalPages ? absoluteUrl(ctx.origin, pagePath(basePath, page + 1)) : null,
    feed: {
      href: absoluteUrl(ctx.origin, `/${type.slug}/feed.xml`),
      title: `${type.name} | ${ctx.site.name}`,
    },
  })
  const jsonLd = [
    buildOrganization(ctx.site),
    buildWebSite(ctx.site),
    buildCollectionPage(ctx.site, {
      url: meta.canonical,
      title: heading,
      description: meta.description,
    }),
    buildBreadcrumb([
      { name: ctx.site.name, url: `${ctx.origin}/` },
      { name: type.name, url: absoluteUrl(ctx.origin, `/${type.slug}`) },
      { name: author.name, url: meta.canonical },
    ]),
  ]

  return c.html(
    <ctx.theme.Layout
      meta={meta}
      jsonLd={jsonLd}
      nav={ctx.nav}
      search={ctx.search}
      themeSettings={ctx.themeSettings}
      extras={ctx.siteExtras}
    >
      <ctx.theme.PostList
        heading={heading}
        description={author.bio}
        avatar={author.avatar}
        items={result.items.map((post) => ({
          ...post,
          href: `/${type.slug}/${post.slug}`,
        }))}
        pagination={{ page, totalPages, basePath }}
        formatDate={ctx.formatDate}
        messages={ctx.messages.pagination}
      />
    </ctx.theme.Layout>,
  )
}

async function notFound(c: Context<AppEnv>) {
  const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
  const meta = ctx.meta({ title: ctx.messages.notFound.title, path: c.req.path, noindex: true })
  const { notFoundPageId } = await c.var.kanso.settings.site()
  const custom = notFoundPageId ? await c.var.kanso.pages.findPublishedById(notFoundPageId) : null
  let body = (
    <section class="page">
      <h1>{ctx.messages.notFound.title}</h1>
      <p>{ctx.messages.notFound.body}</p>
      <form class="error-page-search" action="/search" method="get">
        <label for="not-found-q">{ctx.search.label}</label>
        <input
          id="not-found-q"
          type="search"
          name="q"
          placeholder={ctx.search.placeholder}
          maxlength={100}
        />
        <button type="submit">{ctx.search.button}</button>
      </form>
      <p>
        <a href="/">{ctx.messages.notFound.home}</a>
      </p>
    </section>
  )
  if (custom) {
    if (custom.sectionsJson) {
      const sections = await prepareSections(c.var.kanso, ctx.theme, custom.sectionsJson)
      body = <SectionsBody sections={sections} formatDate={ctx.formatDate} />
    } else {
      const prepared = await prepareForms(
        c,
        await prepareCalendars(c, custom.bodyHtml, ctx),
        '/404',
        undefined,
        ctx,
      )
      const bodyHtml = await withResponsiveImages(c.var.kanso, prepared.html)
      body = (
        <article class="page">
          <h1>{custom.title}</h1>
          {raw(bodyHtml)}
        </article>
      )
    }
  }
  return c.html(
    <ctx.theme.Layout
      meta={meta}
      nav={ctx.nav}
      search={ctx.search}
      themeSettings={ctx.themeSettings}
      extras={custom?.customCss ? { ...ctx.siteExtras, pageCss: custom.customCss } : ctx.siteExtras}
    >
      {body}
    </ctx.theme.Layout>,
    404,
  )
}

/** A 410 rule: the theme's chrome with the built-in "removed" message, never indexed. */
async function gone(c: Context<AppEnv>) {
  const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
  const meta = ctx.meta({ title: ctx.messages.gone.title, path: c.req.path, noindex: true })
  return c.html(
    <ctx.theme.Layout
      meta={meta}
      nav={ctx.nav}
      search={ctx.search}
      themeSettings={ctx.themeSettings}
      extras={ctx.siteExtras}
    >
      <section class="page">
        <h1>{ctx.messages.gone.title}</h1>
        <p>{ctx.messages.gone.body}</p>
        <p>
          <a href="/">{ctx.messages.gone.home}</a>
        </p>
      </section>
    </ctx.theme.Layout>,
    410,
  )
}

/**
 * Counts a GET for a path nothing answers, for the redirects screen. Runs
 * after the response and can never fail the request.
 */
function recordMissing(c: Context<AppEnv>, path: string) {
  if (c.req.method !== 'GET') return
  const kanso = c.var.kanso
  // Inside the promise chain, so even a synchronous failure only drops the count.
  const work = Promise.resolve()
    .then(() => kanso.notFound.record(path))
    .catch(() => {})
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No ExecutionContext (non-Workers runtime): the write still proceeds.
  }
}

/** No page, post type or term answers `path`: a redirect rule, or a 404 that is counted. */
async function missing(c: Context<AppEnv>, path: string) {
  const hit = await c.var.kanso.redirects.findByPath(path)
  if (hit?.status === GONE_STATUS) return gone(c)
  if (hit) return c.redirect(hit.to, hit.status)
  recordMissing(c, path)
  return notFound(c)
}
