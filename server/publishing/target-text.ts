// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import type { Platform } from '../media/mp4'

// Text for a single account (target): title for YouTube and caption. Order used when sending:
// account text, then the platform text in contents.platform_json, then the main text.
export interface TargetText {
  title?: string
  caption?: string
}

export function parseTargetText(json: string | null | undefined): TargetText {
  if (!json) return {}
  try {
    const v = JSON.parse(json) as TargetText
    return { ...(v.title ? { title: v.title } : {}), ...(v.caption ? { caption: v.caption } : {}) }
  }
  catch {
    return {}
  }
}

export const targetTextJson = (t: TargetText | null | undefined): string | null =>
  t && (t.title || t.caption) ? JSON.stringify({ ...(t.title ? { title: t.title } : {}), ...(t.caption ? { caption: t.caption } : {}) }) : null

// Content as the adapter sees it for one target: account text is layered over the platform text, so the adapter
// can read platform_json as usual. Other settings in platform_json (TikTok privacy, for example) stay put.
export function contentForTarget<T extends { platformJson: string | null }>(content: T, target: { platform: string, textJson: string | null }): T {
  const own = parseTargetText(target.textJson)
  if (!own.title && !own.caption) return content
  const all = content.platformJson ? JSON.parse(content.platformJson) as Partial<Record<Platform, Record<string, unknown>>> : {}
  const platform = target.platform as Platform
  all[platform] = { ...(all[platform] ?? {}), ...own }
  return { ...content, platformJson: JSON.stringify(all) }
}
