// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { describe, expect, it } from 'vitest'
import { credentialExtra, instanceCredential, isInstanceCredential, publicCredential, tiktokMode } from '../../server/utils/platform-credentials'

const env = (vars: Record<string, string>) => (name: string) => vars[name]

describe('app platform dari env', () => {
  it('butuh ID dan secret sekaligus', () => {
    expect(instanceCredential(env({ POSMED_APP_GOOGLE_ID: 'g.apps' }), 'w', 'google')).toBeNull()
    const row = instanceCredential(env({ POSMED_APP_GOOGLE_ID: 'g.apps', POSMED_APP_GOOGLE_SECRET: 's' }), 'w', 'google')!
    expect(row).toMatchObject({ workspaceId: 'w', platform: 'google', clientId: 'g.apps', status: 'ok' })
    expect(isInstanceCredential(row)).toBe(true)
    expect(publicCredential(row)).toMatchObject({ managed: true, clientId: 'g.apps' })
  })

  it('config ID Meta dan mode TikTok ikut terbaca', () => {
    const meta = instanceCredential(env({ POSMED_APP_INSTAGRAM_ID: '1', POSMED_APP_INSTAGRAM_SECRET: 's', POSMED_APP_INSTAGRAM_CONFIG_ID: '123456' }), 'w', 'instagram')
    expect(credentialExtra(meta).configId).toBe('123456')
    const tiktok = instanceCredential(env({ POSMED_APP_TIKTOK_ID: 'k', POSMED_APP_TIKTOK_SECRET: 's', POSMED_APP_TIKTOK_MODE: 'inbox' }), 'w', 'tiktok')
    expect(tiktokMode(tiktok)).toBe('inbox')
  })
})
