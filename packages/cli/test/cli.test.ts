// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { configPath, normalizeUrl, resolveConfig, writeConfigFile } from '../src/config'
import { parseUserTime } from '../src/index'
import { probeFile } from '../src/media'
import { table } from '../src/output'

describe('konfigurasi CLI', () => {
  it('flag menang atas env, env menang atas file config', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'posmed-cli-'))
    const env = { XDG_CONFIG_HOME: dir }
    const path = configPath(env)
    await writeConfigFile({ url: 'https://file.example', key: 'pm_file' }, path)
    expect((await stat(path)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ url: 'https://file.example', key: 'pm_file' })
    expect(await resolveConfig({}, env)).toEqual({ url: 'https://file.example', key: 'pm_file' })
    expect(await resolveConfig({}, { ...env, POSMED_URL: 'https://env.example/', POSMED_API_KEY: 'pm_env' })).toEqual({ url: 'https://env.example', key: 'pm_env' })
    expect(await resolveConfig({ url: 'https://flag.example/api/v1', key: 'pm_flag' }, { ...env, POSMED_API_KEY: 'pm_env' })).toEqual({ url: 'https://flag.example', key: 'pm_flag' })
  })

  it('tanpa server atau key meminta login', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'posmed-cli-'))
    await expect(resolveConfig({}, { XDG_CONFIG_HOME: dir })).rejects.toMatchObject({ code: 'not_logged_in' })
  })

  it('alamat server dirapikan, yang bukan URL ditolak', () => {
    expect(normalizeUrl(' https://posmed.example/api/ ')).toBe('https://posmed.example')
    expect(() => normalizeUrl('posmed.example')).toThrow(/Not a valid URL/)
  })
})

describe('waktu dari pengguna', () => {
  it('ISO dengan zona dikirim apa adanya, tanpa zona dibaca sebagai waktu lokal', () => {
    expect(parseUserTime('2026-11-12T07:00:00+07:00')).toBe('2026-11-12T07:00:00+07:00')
    expect(parseUserTime('2026-11-12 07:00')).toBe(new Date('2026-11-12T07:00').toISOString())
    expect(parseUserTime('2026-11-12')).toBe(new Date('2026-11-12T00:00').toISOString())
  })

  it('format lain ditolak', () => {
    expect(() => parseUserTime('besok')).toThrow(/YYYY-MM-DD HH:MM/)
    expect(() => parseUserTime('2026-13-45 07:00')).toThrow(/Not a valid time/)
  })
})

describe('cek video lokal', () => {
  it('memakai aturan platform yang sama dengan server', async () => {
    const { info, checks } = await probeFile('test/fixtures/media/tegak-2s.mp4')
    expect(info.durationSec).toBe(2)
    expect(checks.youtube?.ok).toBe(true)
    expect(checks.facebook?.reasons).toEqual([{ code: 'too_short', min: 3 }])
  })

  it('file yang bukan MP4 dan file yang tidak ada diberi pesan jelas', async () => {
    await expect(probeFile('test/fixtures/media/bukan-video.mp4')).rejects.toMatchObject({ code: 'not_mp4', message: 'Not an MP4 file' })
    await expect(probeFile('tidak-ada.mp4')).rejects.toMatchObject({ code: 'file_not_found' })
  })
})

it('tabel rata kiri dengan judul huruf besar', () => {
  expect(table([['youtube', 'ok'], ['tiktok', 'no']], ['platform', 'ok'])).toBe('PLATFORM  OK\nyoutube   ok\ntiktok    no')
})
