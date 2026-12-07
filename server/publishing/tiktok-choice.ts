// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { contents } from '../db/schema'
import type { Db } from '../db/types'
import { TIKTOK_PRIVACY } from '../platforms/tiktok'
import { tiktokSettings } from './tiktok'

type ContentRow = typeof contents.$inferSelect

// TikTok privacy and interaction choices when scheduling a draft with Direct Post. Drafts from the API, or ones
// saved before privacy was chosen, have no privacy yet. given from the request body is saved to the content if present.
// Returns null when complete, or the field name and its code when not.
export async function applyTiktokChoice(db: Db, content: ContentRow | undefined, given: unknown): Promise<{ field: string, code: string } | null> {
  if (given && typeof given === 'object') {
    const g = given as Record<string, unknown>
    if (!(TIKTOK_PRIVACY as readonly unknown[]).includes(g.privacy)) return { field: 'tiktok.privacy', code: 'invalid' }
    if (g.brandContent === true && g.privacy === 'SELF_ONLY') return { field: 'tiktok.privacy', code: 'branded_private' }
    if (!content) return { field: 'tiktok.privacy', code: 'required' }
    const json = content.platformJson ? JSON.parse(content.platformJson) as Record<string, unknown> : {}
    const flags = Object.fromEntries((['allowComment', 'allowDuet', 'allowStitch', 'brandOrganic', 'brandContent', 'aigc'] as const).filter(k => g[k] === true).map(k => [k, true]))
    const caption = tiktokSettings(content).caption
    json.tiktok = { ...(caption ? { caption } : {}), privacy: g.privacy, ...flags }
    await db.update(contents).set({ platformJson: JSON.stringify(json) }).where(eq(contents.id, content.id))
    return null
  }
  return content && tiktokSettings(content).privacy ? null : { field: 'tiktok.privacy', code: 'required' }
}
