// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// Server URL and API key. Order: the --url and --key flags, then the POSMED_URL and POSMED_API_KEY env vars, then
// ~/.config/posmed/config.json written by `posmed login`.

export interface Config { url: string, key: string }

export function configPath(env = process.env) {
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(base, 'posmed', 'config.json')
}

export async function readConfigFile(path = configPath()): Promise<Partial<Config>> {
  try {
    const data = JSON.parse(await readFile(path, 'utf8'))
    return { url: typeof data.url === 'string' ? data.url : undefined, key: typeof data.key === 'string' ? data.key : undefined }
  }
  catch {
    return {}
  }
}

export async function writeConfigFile(config: Config, path = configPath()) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  // An older file may have looser permissions, and writeFile doesn't change them.
  await chmod(path, 0o600)
}

export async function removeConfigFile(path = configPath()) {
  await rm(path, { force: true })
}

export function normalizeUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, '').replace(/\/api(\/v1)?$/, '')
  if (!/^https?:\/\/[^/]+/.test(clean)) throw new CliError('invalid_url', `Not a valid URL: ${url}`)
  return clean
}

export async function resolveConfig(flags: { url?: string, key?: string }, env = process.env, path = configPath(env)): Promise<Config> {
  const file = await readConfigFile(path)
  const url = flags.url || env.POSMED_URL || file.url
  const key = flags.key || env.POSMED_API_KEY || file.key
  if (!url || !key) throw new CliError('not_logged_in', 'No server or API key. Run `posmed login`, or set POSMED_URL and POSMED_API_KEY.')
  return { url: normalizeUrl(url), key }
}

// Errors shown to the user without a stack trace. code is used in the --json output.
export class CliError extends Error {
  constructor(public code: string, message: string, public data?: unknown) {
    super(message)
  }
}
