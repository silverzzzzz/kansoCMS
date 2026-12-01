import { z } from 'zod'

/** A link a visitor may be sent to: a path on the site or an http(s) URL. */
export const redirectUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    if (value.startsWith('/')) return !value.startsWith('//')
    try {
      const url = new URL(value)
      return url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
      return false
    }
  }, 'Use an http(s) URL or a path beginning with /')
