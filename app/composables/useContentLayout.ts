// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// The chosen view for video lists, list or grid, shared by the Video page and brand pages.
export function useContentLayout() {
  return useCookie<'list' | 'grid'>('posmed-videos-layout', { default: () => 'list', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
}
