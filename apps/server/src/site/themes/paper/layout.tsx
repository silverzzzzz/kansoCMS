import { raw } from 'hono/html'
import { Head } from '../../head.tsx'
import { AccentStyle, BodyEndExtras, FooterExtras, SiteHeadExtras, SiteNav } from '../chrome.tsx'
import type { LayoutProps } from '../types.ts'

/**
 * Paper theme shell. Styling comes from /themes/paper.css in apps/server/public;
 * optional integration scripts are supplied explicitly by the renderer.
 */
export function PaperLayout({
  meta,
  jsonLd,
  nav,
  search,
  scripts = [],
  themeSettings,
  extras,
  chrome = 'full',
  notice,
  children,
}: LayoutProps) {
  return (
    <>
      {raw('<!DOCTYPE html>')}
      <html lang={meta.locale}>
        <head>
          <Head meta={meta} jsonLd={jsonLd} />
          <link rel="stylesheet" href="/themes/paper.css" />
          <AccentStyle settings={themeSettings} />
          {scripts.map((src) => (
            <script src={src} async defer></script>
          ))}
          <SiteHeadExtras extras={extras} />
        </head>
        <body class="theme-paper">
          {notice && <div class="site-notice">{notice}</div>}
          <header class="site-header site-header--paper">
            <a class="site-title" href="/">
              {meta.siteName}
            </a>
            {meta.siteDescription && <p class="site-tagline">{meta.siteDescription}</p>}
            {chrome === 'full' && (
              <>
                <nav class="site-nav">
                  <SiteNav items={nav} />
                </nav>
                {/* biome-ignore lint/a11y/useSemanticElements: Keep the GET form itself as the search landmark. */}
                <form class="site-search" role="search" action="/search" method="get">
                  <label class="visually-hidden" for="site-search-q">
                    {search.label}
                  </label>
                  <input
                    id="site-search-q"
                    type="search"
                    name="q"
                    placeholder={search.placeholder}
                    maxlength={100}
                  />
                  <button type="submit">{search.button}</button>
                </form>
              </>
            )}
          </header>
          <main class="site-main">{children}</main>
          <footer class="site-footer">
            <nav class="site-nav">
              <SiteNav items={nav} />
            </nav>
            <FooterExtras settings={themeSettings} />
            <small>
              © {new Date().getFullYear()} {meta.siteName}
            </small>
          </footer>
          <BodyEndExtras extras={extras} />
        </body>
      </html>
    </>
  )
}
