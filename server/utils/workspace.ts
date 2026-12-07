// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { H3Event } from 'h3'
import { and, asc, eq, sql } from 'drizzle-orm'
import { planLimits, users, workspaceMembers, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { slugify } from './slug'

// The active workspace is picked via cookie, but membership is rechecked on the server on every request.
// A workspace the user doesn't belong to is treated like one that doesn't exist, so other workspace IDs
// can't be probed through error messages.
export const WORKSPACE_COOKIE = 'posmed_ws'

export type WorkspaceRole = 'owner' | 'editor'

export interface WorkspaceSummary {
  id: string
  name: string
  slug: string
  timezone: string
  role: WorkspaceRole
  ownerUserId: string
}

export async function listWorkspaces(db: Db, userId: string): Promise<WorkspaceSummary[]> {
  return db
    .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, timezone: workspaces.timezone, role: workspaceMembers.role, ownerUserId: workspaces.ownerUserId })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.userId, userId), sql`${workspaces.suspendedAt} IS NULL`))
    .orderBy(asc(workspaces.createdAt))
}

// The requested workspace if the user is a member, otherwise their first workspace.
export function pickWorkspace(list: WorkspaceSummary[], requestedId: string | undefined): WorkspaceSummary | null {
  return list.find(w => w.id === requestedId) ?? list[0] ?? null
}

export async function findMembership(db: Db, userId: string, workspaceId: string): Promise<WorkspaceSummary | null> {
  const list = await listWorkspaces(db, userId)
  return list.find(w => w.id === workspaceId) ?? null
}

// Workspace count limit follows the owner's plan. NULL means unlimited, as with the ce plan.
export async function canCreateWorkspace(db: Db, ownerUserId: string): Promise<boolean> {
  const [limit] = await db.select({ max: planLimits.maxWorkspaces })
    .from(users).innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(users.id, ownerUserId)).limit(1)
  if (!limit || limit.max === null) return true
  const [owned] = await db.select({ n: sql<number>`count(*)` }).from(workspaces).where(eq(workspaces.ownerUserId, ownerUserId))
  return (owned?.n ?? 0) < limit.max
}

export function workspaceSlug(name: string, id: string): string {
  return `${slugify(name, 30)}-${id.slice(-4).toLowerCase()}`
}

export interface WorkspaceContext {
  user: AuthUser
  sessionId: string
  workspace: WorkspaceSummary
  workspaces: WorkspaceSummary[]
}

// The signed-in user with their active workspace. Used by every API that reads workspace data,
// whose queries then go through scoped(db, workspace.id).
export async function requireWorkspace(event: H3Event, role?: WorkspaceRole): Promise<WorkspaceContext> {
  const auth = await requireAuth(event)
  const list = await listWorkspaces(getDb(event), auth.user.id)
  const requested = getCookie(event, WORKSPACE_COOKIE)
  // Data-changing requests must not silently switch to another workspace when the cookie is invalid,
  // so changes don't land in a workspace nobody meant. For reads, the first workspace is used.
  if (requested && !['GET', 'HEAD'].includes(event.method) && !list.some(w => w.id === requested)) {
    throw apiError(409, 'workspace_changed')
  }
  const workspace = pickWorkspace(list, requested)
  if (!workspace) throw apiError(403, 'no_workspace')
  if (role === 'owner' && workspace.role !== 'owner') throw apiError(403, 'forbidden')
  return { ...auth, workspace, workspaces: list }
}

export function setWorkspaceCookie(event: H3Event, workspaceId: string): void {
  setCookie(event, WORKSPACE_COOKIE, workspaceId, {
    httpOnly: true,
    secure: !import.meta.dev,
    sameSite: 'lax',
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
  })
}

// Who's making a dashboard request: login sessions only. Internal routes under server/api don't accept API keys,
// external clients use /api/v1, whose shape is guaranteed stable.
export async function requireSessionActor(event: H3Event): Promise<{ workspaceId: string, userId: string }> {
  const ctx = await requireWorkspace(event)
  return { workspaceId: ctx.workspace.id, userId: ctx.user.id }
}
