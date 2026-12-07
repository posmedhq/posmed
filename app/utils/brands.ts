// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Brand and social account data shapes used by the Brand and Akun sosmed pages.
export interface BrandChannelView {
  id: string
  platform: Platform
  handle: string | null
  displayName: string
  avatarUrl: string | null
  status: 'active' | 'reauth_required' | 'disconnected'
  defaultTime: string
}

export interface BrandView {
  id: string
  slug: string
  name: string
  timezone: string
  logoUrl: string | null
  pausedAt: number | null
  createdAt: number
  channels: BrandChannelView[]
}

export interface ChannelView {
  id: string
  platform: Platform
  externalId: string
  handle: string | null
  displayName: string
  avatarUrl: string | null
  status: 'active' | 'reauth_required' | 'disconnected'
  brands: { id: string, name: string }[]
  // Date the account has to be reconnected by, before the token can no longer be extended. null when there's no
  // limit.
  reauthBy?: number | null
}

// Starting times when an account is ticked in the brand form, same as DEFAULT_TIMES on the server.
export const BRAND_DEFAULT_TIMES: Record<Platform, string> = { youtube: '07:00', instagram: '12:00', facebook: '12:00', threads: '12:00', tiktok: '19:00' }

// API ID the way the server builds it (lowercase a-z and digits), as a preview before saving.
export function brandSlugPreview(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 36) || 'brand'
}
