// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Reset a password from the server, for CE installs that can't send email yet. All of that account's sessions are
// revoked too.
//
// Docker or local (libSQL):     PASSWORD_PEPPER=... node scripts/reset-password.mjs <email>
// Workers (D1):                 PASSWORD_PEPPER=... node scripts/reset-password.mjs <email> --d1 <nama-database> [--remote]
//                               --persist-to <folder> for a local D1 in a folder other than .wrangler/state.
// Add --disable-2fa to also turn off two-step verification, for example when the account owner lost their phone.
//
// PASSWORD_PEPPER must match the server's, otherwise the new password won't match at login.
// The new password is asked for in a prompt, or read from the POSMED_NEW_PASSWORD env var for automation.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../server/utils/password.ts'

const args = process.argv.slice(2)
const email = args[0]?.trim().toLowerCase()
const d1Index = args.indexOf('--d1')
const d1 = d1Index >= 0 ? args[d1Index + 1] : undefined
const remote = args.includes('--remote')
const persistIndex = args.indexOf('--persist-to')
const persistTo = persistIndex >= 0 ? args[persistIndex + 1] : undefined
const disable2fa = args.includes('--disable-2fa')

function fail(message) {
  console.error(`Gagal: ${message}`)
  process.exit(1)
}

if (!email || email.startsWith('--')) fail('pemakaian: node scripts/reset-password.mjs <email> [--d1 <nama-database> [--remote]]')
if (d1Index >= 0 && !d1) fail('--d1 butuh nama database, sama dengan database_name di wrangler.toml.')
const pepper = process.env.PASSWORD_PEPPER?.trim()
if (!pepper) fail('PASSWORD_PEPPER belum diisi. Pakai nilai yang sama dengan server.')

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    let muted = false
    rl._writeToOutput = (text) => {
      if (!muted) process.stdout.write(text)
    }
    rl.question(question, (answer) => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer)
    })
    muted = true
  })
}

let password = process.env.POSMED_NEW_PASSWORD
if (!password) {
  password = await askHidden('Password baru: ')
  const again = await askHidden('Ulangi password baru: ')
  if (password !== again) fail('kedua password tidak sama.')
}
if ([...password].length < PASSWORD_MIN_LENGTH) fail(`password minimal ${PASSWORD_MIN_LENGTH} karakter.`)
if (password.length > PASSWORD_MAX_LENGTH) fail('password terlalu panjang.')
const common = new Set(JSON.parse(readFileSync(new URL('../server/data/common-passwords.json', import.meta.url), 'utf8')))
if (common.has(password.toLowerCase())) fail('password ini terlalu umum. Pilih yang lain.')

const hash = await hashPassword(password, pepper)
const now = Date.now()

if (d1) {
  // Values are inlined as SQL literals. The email is escaped, the hash only contains base64url characters and $.
  const lit = value => `'${String(value).replace(/'/g, '\'\'')}'`
  const sql = [
    `UPDATE users SET password_hash = ${lit(hash)} WHERE email = ${lit(email)} RETURNING id;`,
    `UPDATE sessions SET revoked_at = ${now} WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE email = ${lit(email)}) RETURNING user_id;`,
    ...(disable2fa ? [`DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE email = ${lit(email)}) RETURNING user_id;`] : []),
  ].join(' ')
  const extra = persistTo && !remote ? ['--persist-to', persistTo] : []
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', d1, remote ? '--remote' : '--local', ...extra, '--json', '--command', sql], { encoding: 'utf8' })
  // Count rows from RETURNING, because local D1 doesn't fill in meta.changes.
  const results = JSON.parse(out)
  if (!results?.[0]?.results?.length) fail(`akun ${email} tidak ditemukan di database ${d1}${remote ? '' : ' (lokal)'}.`)
  console.log(`Password ${email} sudah direset dan ${results?.[1]?.results?.length ?? 0} sesi dicabut.${disable2fa ? ` 2FA ${results?.[2]?.results?.length ? 'dimatikan' : 'memang tidak aktif'}.` : ''}`)
}
else {
  const { createClient } = await import('@libsql/client')
  const client = createClient({ url: process.env.POSMED_DATABASE_URL ?? 'file:.data/posmed.db' })
  const [user, sessions, mfa] = await client.batch([
    { sql: 'UPDATE users SET password_hash = ? WHERE email = ?', args: [hash, email] },
    { sql: 'UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE email = ?)', args: [now, email] },
    ...(disable2fa ? [{ sql: 'DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE email = ?)', args: [email] }] : []),
  ], 'write')
  client.close()
  if (!user.rowsAffected) fail(`akun ${email} tidak ditemukan.`)
  console.log(`Password ${email} sudah direset dan ${sessions.rowsAffected} sesi dicabut.${disable2fa ? ` 2FA ${mfa?.rowsAffected ? 'dimatikan' : 'memang tidak aktif'}.` : ''}`)
}
