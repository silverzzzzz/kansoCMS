import { zValidator } from '@hono/zod-validator'
import { KansoError, renderRichText } from '@kanso/core'
import {
  idSchema,
  pageCssSchema,
  pageSectionsSchema,
  richTextDocSchema,
  sectionValuesSchemaFor,
} from '@kanso/shared'
import { ADMIN_PATH } from '@kanso/shared/admin-path'
import { Hono } from 'hono'
import { raw } from 'hono/html'
import type { Child } from 'hono/jsx'
import { z } from 'zod'
import { canUseRawHtml } from '../api/principal.ts'
import { validationHook } from '../api/validate.ts'
import type { AppEnv } from '../env.ts'
import { authenticate } from '../middleware/auth.ts'
import { loadSiteContext, type SiteRequestContext } from './context.ts'
import { preparePageBody, renderPage, renderPost } from './render.tsx'
import { prepareSections, SectionsBody } from './sections.tsx'

const previewParamSchema = z.object({ kind: z.enum(['page', 'post']), id: idSchema })

const draftPageSchema = z.object({
  title: z.string().trim().max(200).default(''),
  /** Section drafts (the customize editor). Without them the rich-text body is shown. */
  sections: pageSectionsSchema.optional(),
  /** Unsaved theme settings for the active theme; falls back to the stored ones. */
  themeSettings: z.record(z.string(), z.unknown()).optional(),
  /** An unsaved rich-text body (the code editor's preview). */
  bodyJson: richTextDocSchema.optional(),
  /** Unsaved page CSS. Like saving it, administrators only. */
  customCss: pageCssSchema.optional(),
})

/** The bar above a preview, so nobody mistakes a draft for the published page. */
function previewNotice(ctx: SiteRequestContext, editPath?: string) {
  if (!editPath) return <p>{ctx.messages.preview.shared}</p>
  return (
    <>
      <p>{ctx.messages.preview.draft}</p>
      <a href={`${ADMIN_PATH}${editPath}`}>{ctx.messages.preview.edit}</a>
    </>
  )
}

export const preview = new Hono<AppEnv>()
  .use('*', authenticate)
  /**
   * Login-free draft preview via an issued share link. Registered before
   * `/:kind/:id` so `share` is never parsed as a content kind. `preview: true`
   * already emits noindex + nofollow; no-store keeps drafts out of caches.
   */
  .get('/share/:token', async (c) => {
    const { targetType, targetId } = await c.var.kanso.shareLinks.resolve(c.req.param('token'))
    c.header('cache-control', 'no-store')
    c.header('x-robots-tag', 'noindex, nofollow')

    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    const options = { preview: true, ctx, notice: previewNotice(ctx) }
    if (targetType === 'page') {
      return renderPage(c, await c.var.kanso.pages.get(targetId), options)
    }
    const post = await c.var.kanso.posts.getWithRelations(targetId)
    const type = await c.var.kanso.postTypes.get(post.postTypeId)
    return renderPost(c, post, type, options)
  })
  .get('/:kind/:id', zValidator('param', previewParamSchema, validationHook), async (c) => {
    if (c.var.principal?.kind !== 'session') throw KansoError.unauthorized()
    const { kind, id } = c.req.valid('param')
    c.header('cache-control', 'no-store')
    c.header('x-robots-tag', 'noindex')

    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    const notice = previewNotice(ctx, `/${kind}s/${id}`)
    if (kind === 'page') {
      return renderPage(c, await c.var.kanso.pages.get(id), { preview: true, ctx, notice })
    }
    const post = await c.var.kanso.posts.getWithRelations(id)
    const type = await c.var.kanso.postTypes.get(post.postTypeId)
    return renderPost(c, post, type, { preview: true, ctx, notice })
  })
  /**
   * Render an unsaved page: section drafts for the customize editor, or a
   * rich-text body with its CSS for the code editor. Raw HTML blocks and CSS
   * are rendered for administrators only, the same rule as saving them.
   */
  .post('/draft/page', zValidator('json', draftPageSchema, validationHook), async (c) => {
    if (c.var.principal?.kind !== 'session') throw KansoError.unauthorized()
    const { title, sections, themeSettings, bodyJson, customCss } = c.req.valid('json')
    c.header('cache-control', 'no-store')
    c.header('x-robots-tag', 'noindex')

    const admin = canUseRawHtml(c.var.principal)
    const css = customCss?.trim() || null
    if (css !== null && !admin) throw KansoError.forbidden('Custom CSS is for administrators')
    const ctx = await loadSiteContext(c.var.kanso, c.env.SITE_URL)
    const draftParsed = themeSettings
      ? sectionValuesSchemaFor(ctx.theme.settingsFields).safeParse(themeSettings)
      : null
    const draftTheme = draftParsed?.success ? draftParsed.data : ctx.themeSettings
    const meta = ctx.meta({ title: title || null, path: '/', noindex: true, nofollow: true })
    const extras = css ? { ...ctx.siteExtras, pageCss: css } : ctx.siteExtras
    let content: Child
    let scripts: string[] = []
    if (sections) {
      const prepared = await prepareSections(c.var.kanso, ctx.theme, sections)
      content = <SectionsBody sections={prepared} formatDate={ctx.formatDate} />
    } else {
      const html = bodyJson ? renderRichText(bodyJson, { allowRawHtml: admin }) : ''
      const body = await preparePageBody(c, html, '/', ctx)
      scripts = body.scripts
      content = (
        <article class="page">
          {title && <h1>{title}</h1>}
          {raw(body.html)}
        </article>
      )
    }
    return c.html(
      <ctx.theme.Layout
        meta={meta}
        nav={ctx.nav}
        search={ctx.search}
        scripts={scripts}
        themeSettings={draftTheme}
        extras={extras}
      >
        {content}
      </ctx.theme.Layout>,
    )
  })
