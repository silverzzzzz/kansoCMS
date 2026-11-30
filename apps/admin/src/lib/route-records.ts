import { notFound } from '@tanstack/react-router'
import { ApiError } from '../api/errors.ts'
import type { RecordKind } from '../components/RouteStatus.tsx'

/** The record ID in a URL. Anything but a positive integer is a page that does not exist. */
export function recordId(value: string, kind: RecordKind): number {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound({ data: { kind } })
  return id
}

/**
 * Loads a record for a route; a 404 from the API renders the "not found" panel. The route
 * must set `notFoundComponent`: the router hands a loader's notFound() to the nearest route
 * that sets it, and would otherwise fall back to the root, outside the layout.
 */
export async function loadRecord<T>(kind: RecordKind, load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound({ data: { kind } })
    throw error
  }
}
