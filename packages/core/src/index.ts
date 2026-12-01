// Cloudflare types are imported as a module (not the ambient globals) so that
// browser programs — apps/admin pulls this graph in via the type-only
// `ApiType` import — can type-check core without Workers globals.
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { createDb } from './db/client.ts'
import { activityService } from './services/activity.ts'
import { analyticsService } from './services/analytics.ts'
import { authService } from './services/auth.ts'
import { bookingsService } from './services/bookings.ts'
import { cacheVersionService } from './services/cache-version.ts'
import { calendarService } from './services/calendar.ts'
import { formsService } from './services/forms.ts'
import { housekeepingService } from './services/housekeeping.ts'
import { mediaService } from './services/media.ts'
import { menusService } from './services/menus.ts'
import { notFoundService } from './services/not-found.ts'
import { pagesService } from './services/pages.ts'
import { passkeyService } from './services/passkeys.ts'
import { postTypesService } from './services/post-types.ts'
import { postsService } from './services/posts.ts'
import { rateLimitsService } from './services/rate-limits.ts'
import { redirectsService } from './services/redirects.ts'
import { revisionsService } from './services/revisions.ts'
import { searchService } from './services/search.ts'
import { settingsService } from './services/settings.ts'
import { shareLinksService } from './services/share-links.ts'
import { staffService } from './services/staff.ts'
import { starterService } from './services/starter.ts'
import { taxonomiesService } from './services/taxonomies.ts'
import { transferService } from './services/transfer.ts'
import { usersService } from './services/users.ts'

export { type FeedOptions, feedEntries, parseIcal } from './calendar/ical.ts'
export {
  effectiveExcerpt,
  extractExcerpt,
  plainText,
  type RenderOptions,
  renderRichText,
} from './content/index.ts'
export { buildBookingsCsv, buildSubmissionsCsv, type SubmissionCsvRow } from './forms/csv.ts'
export {
  type BookingNotificationInput,
  buildBookingNotification,
  buildSubmissionNotification,
  type SubmissionNotification,
  type SubmissionNotificationInput,
} from './mail/notification.ts'
export { analyticsDayKey, BOT_UA_PATTERN } from './services/analytics.ts'

export interface KansoBindings {
  db: D1Database
  media: R2Bucket
}

/**
 * Entry point for everything outside `core`. Construct once per request from
 * the Worker `env` (bindings are request-safe; no module-level state).
 */
export function createKanso(bindings: KansoBindings) {
  const db = createDb(bindings.db)
  return {
    db,
    bucket: bindings.media,
    activity: activityService(db),
    analytics: analyticsService(db),
    auth: authService(db),
    bookings: bookingsService(db),
    cacheVersion: cacheVersionService(db),
    calendar: calendarService(db),
    forms: formsService(db),
    housekeeping: housekeepingService(db),
    media: mediaService(db, bindings.media),
    menus: menusService(db),
    notFound: notFoundService(db),
    settings: settingsService(db),
    pages: pagesService(db),
    passkeys: passkeyService(db),
    postTypes: postTypesService(db),
    posts: postsService(db),
    rateLimits: rateLimitsService(db),
    redirects: redirectsService(db),
    revisions: revisionsService(db),
    search: searchService(db),
    shareLinks: shareLinksService(db),
    staff: staffService(db),
    starter: starterService(db, bindings.media),
    taxonomies: taxonomiesService(db),
    transfer: transferService(db),
    users: usersService(db),
  }
}

export type Kanso = ReturnType<typeof createKanso>

export type { Db } from './db/client.ts'
export { KansoError, type KansoErrorCode } from './errors.ts'
export type { ActivityEntry } from './services/activity.ts'
export type { HousekeepingReport } from './services/housekeeping.ts'
export type { PasskeyService, RelyingParty } from './services/passkeys.ts'
export type { PostContentInput } from './services/posts.ts'
export type { RateLimitResult, RateLimitRule } from './services/rate-limits.ts'
export type {
  StarterBuild,
  StarterImage,
  StarterInstallOutcome,
  StarterInstallPlan,
  StarterKept,
  StarterKeptKind,
  StarterMediaRefs,
  StarterRemoval,
  StarterSkipped,
  StarterSkippedKind,
} from './services/starter.ts'
