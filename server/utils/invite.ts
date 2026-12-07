// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { planLimits, users, workspaceInvites, workspaceMembers, workspaces } from '../db/schema'
import type { Db } from '../db/types'
import { sha256Hex } from './secrets'

// Workspace member invites. The random token only lives in the link, the database stores its SHA-256.
// On CE the owner shares the link themselves since there's no email sending yet, on cloud it goes out by email.
export const INVITE_TTL = 7 * 24 * 60 * 60 * 1000

// Members plus still-valid invites, compared against the max_members of the workspace owner's plan.
// NULL means unlimited, as with the ce plan.
export async function canAddMember(db: Db, workspaceId: string, now = Date.now()): Promise<boolean> {
  const [limit] = await db.select({ max: planLimits.maxMembers })
    .from(workspaces)
    .innerJoin(users, eq(users.id, workspaces.ownerUserId))
    .innerJoin(planLimits, eq(planLimits.plan, users.plan))
    .where(eq(workspaces.id, workspaceId)).limit(1)
  if (!limit || limit.max === null) return true
  const [members] = await db.select({ n: sql<number>`count(*)` }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId))
  const [pending] = await db.select({ n: sql<number>`count(*)` }).from(workspaceInvites)
    .where(and(eq(workspaceInvites.workspaceId, workspaceId), isNull(workspaceInvites.acceptedAt), gt(workspaceInvites.expiresAt, now)))
  return (members?.n ?? 0) + (pending?.n ?? 0) < limit.max
}

export interface InviteInfo {
  id: string
  workspaceId: string
  workspaceName: string
  inviterName: string
  invitedBy: string
  email: string
  role: 'owner' | 'editor'
  status: 'valid' | 'expired' | 'used'
}

export async function findInvite(db: Db, token: string, now = Date.now()): Promise<InviteInfo | null> {
  if (!token || token.length > 100) return null
  const [row] = await db.select({
    id: workspaceInvites.id,
    workspaceId: workspaceInvites.workspaceId,
    workspaceName: workspaces.name,
    inviterName: users.name,
    invitedBy: workspaceInvites.createdBy,
    email: workspaceInvites.email,
    role: workspaceInvites.role,
    expiresAt: workspaceInvites.expiresAt,
    acceptedAt: workspaceInvites.acceptedAt,
    suspendedAt: workspaces.suspendedAt,
  })
    .from(workspaceInvites)
    .innerJoin(workspaces, eq(workspaces.id, workspaceInvites.workspaceId))
    .innerJoin(users, eq(users.id, workspaceInvites.createdBy))
    .where(eq(workspaceInvites.tokenHash, await sha256Hex(token)))
    .limit(1)
  if (!row || row.suspendedAt) return null
  const status = row.acceptedAt ? 'used' : row.expiresAt <= now ? 'expired' : 'valid'
  const { expiresAt: _e, acceptedAt: _a, suspendedAt: _s, ...info } = row
  return { ...info, status }
}
