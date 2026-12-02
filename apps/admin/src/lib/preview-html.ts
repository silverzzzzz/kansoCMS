/**
 * Preview HTML is shown in an `srcdoc` frame, whose relative URLs would resolve
 * against the admin. A <base> pointing at the site makes the theme's CSS,
 * images and links load as they do on the public page.
 */
export function injectBase(html: string): string {
  return html.replace(/<head([^>]*)>/i, `<head$1><base href="${window.location.origin}/">`)
}
