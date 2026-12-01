/**
 * Query parameters the public pages read. Plain TypeScript on purpose: the
 * cache middleware needs them, and the admin type-checks the API (and so the
 * middleware) without the server's JSX setup.
 */

/** `?calendar=YYYY-MM`: the month a calendar block shows (Phase 19). */
export const CALENDAR_PARAM = 'calendar'

/** `?booking=<form slug>`: the booking form the other step parameters belong to (Phase 20). */
export const BOOKING_PARAM = 'booking'
