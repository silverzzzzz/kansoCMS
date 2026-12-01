import { MAX_STAFF, type StaffMember, type StaffValues } from '@kanso/shared'
import { asc, count, eq } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { staff } from '../db/schema/index.ts'
import { isUniqueViolation, KansoError } from '../errors.ts'

type Row = typeof staff.$inferSelect

function toStaff(row: Row): StaffMember {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sortOrder: row.sortOrder,
    active: row.active,
    hours: row.hoursJson ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function columns(values: StaffValues) {
  return {
    name: values.name,
    description: values.description,
    sortOrder: values.sortOrder,
    active: values.active,
    hoursJson: values.hours,
  }
}

function throwStaffConflict(error: unknown): never {
  if (isUniqueViolation(error)) throw KansoError.conflict('Staff name already exists')
  throw error
}

/**
 * Staff members for slot bookings (Phase 20 T125). Values arrive checked by
 * `staffInputSchema`. Deleting one keeps their bookings (without the name);
 * a booking form that still lists them simply stops offering them.
 */
export function staffService(db: Db) {
  async function get(id: number): Promise<StaffMember> {
    const row = await db.query.staff.findFirst({ where: eq(staff.id, id) })
    if (!row) throw KansoError.notFound('Staff member')
    return toStaff(row)
  }

  return {
    /** Everyone, in display order. */
    async list(): Promise<StaffMember[]> {
      const rows = await db.query.staff.findMany({ orderBy: [asc(staff.sortOrder), asc(staff.id)] })
      return rows.map(toStaff)
    },

    get,

    async create(values: StaffValues): Promise<StaffMember> {
      const [total] = await db.select({ value: count() }).from(staff)
      if ((total?.value ?? 0) >= MAX_STAFF) {
        throw KansoError.validation(`A site can have at most ${MAX_STAFF} staff members`)
      }
      try {
        const [row] = await db.insert(staff).values(columns(values)).returning()
        if (!row) throw new Error('Staff insert did not return a row')
        return toStaff(row)
      } catch (error) {
        throwStaffConflict(error)
      }
    },

    async update(id: number, values: StaffValues): Promise<StaffMember> {
      try {
        const [row] = await db
          .update(staff)
          .set({ ...columns(values), updatedAt: new Date() })
          .where(eq(staff.id, id))
          .returning()
        if (!row) throw KansoError.notFound('Staff member')
        return toStaff(row)
      } catch (error) {
        throwStaffConflict(error)
      }
    },

    /** Removes the staff member; returns them as they were, for the activity log. */
    async delete(id: number): Promise<StaffMember> {
      const [row] = await db.delete(staff).where(eq(staff.id, id)).returning()
      if (!row) throw KansoError.notFound('Staff member')
      return toStaff(row)
    },
  }
}

export type StaffService = ReturnType<typeof staffService>
