// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Small helpers that paper over differences between drivers.
import { and, eq, type SQL } from 'drizzle-orm'
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Db } from './types'

// Rows changed. D1 uses meta.changes, libSQL rowsAffected, better-sqlite3 changes.
export function changes(result: unknown): number | null {
  const r = result as { meta?: { changes?: number }, rowsAffected?: number, changes?: number } | null
  return r?.meta?.changes ?? r?.rowsAffected ?? r?.changes ?? null
}

// For D1 and libSQL the unique constraint message lives in err.cause.
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { message?: string, cause?: { message?: string } } | null
  return /UNIQUE constraint failed/.test(`${e?.message ?? ''} ${e?.cause?.message ?? ''}`)
}

type TenantTable = SQLiteTable & { workspaceId: SQLiteColumn }

// Every query against a tenant table goes through this helper, so the workspace_id filter is never forgotten.
export function scoped(db: Db, workspaceId: string) {
  if (!workspaceId) throw new Error('scoped() butuh workspaceId.')

  const where = (table: TenantTable, condition?: SQL) =>
    condition ? and(eq(table.workspaceId, workspaceId), condition)! : eq(table.workspaceId, workspaceId)

  const assertSameWorkspace = (values: Record<string, unknown>) => {
    if ('workspaceId' in values && values.workspaceId !== workspaceId) {
      throw new Error('workspaceId pada data berbeda dengan workspace scoped().')
    }
  }

  return {
    workspaceId,
    where,
    select<T extends TenantTable>(table: T, condition?: SQL) {
      return db.select().from(table as SQLiteTable).where(where(table, condition))
    },
    insert<T extends TenantTable>(table: T, values: Record<string, unknown> | Record<string, unknown>[]) {
      const rows = (Array.isArray(values) ? values : [values]).map((row) => {
        assertSameWorkspace(row)
        return { ...row, workspaceId }
      })
      return db.insert(table as SQLiteTable).values(rows as never)
    },
    update<T extends TenantTable>(table: T, set: Record<string, unknown>, condition?: SQL) {
      assertSameWorkspace(set)
      const { workspaceId: _ignored, ...rest } = set
      return db.update(table as SQLiteTable).set(rest as never).where(where(table, condition))
    },
    delete<T extends TenantTable>(table: T, condition?: SQL) {
      return db.delete(table as SQLiteTable).where(where(table, condition))
    },
  }
}

// db.batch exists on the D1 and libSQL drivers but not on the base Db type. All statements succeed or fail together.
export function batch(db: Db, queries: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]): Promise<unknown[]> {
  const runner = db as unknown as { batch?: (q: typeof queries) => Promise<unknown[]> }
  if (!runner.batch) throw new Error('Driver database ini tidak mendukung batch.')
  return runner.batch(queries)
}
