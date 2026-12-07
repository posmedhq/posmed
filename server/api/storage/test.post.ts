// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { eq } from 'drizzle-orm'
import { storageConfigs } from '../../db/schema'

// "Tes tulis-baca": writes a small file, reads its info and contents, then deletes it. S3 buckets also get a CORS
// check, because the browser uploads videos straight to the bucket from the Posmed domain. The result is saved as
// the status.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const row = await loadStorageRow(event, ctx.workspace.id)
  if (!row) throw apiError(409, 'storage_not_configured')

  const content = `Posmed tes tulis-baca ${new Date().toISOString()}`
  const key = `posmed-test/${ulid()}.txt`
  const steps: { step: 'write' | 'read' | 'delete' | 'cors', ok: boolean }[] = []
  const origin = publicOrigin(event)
  let error: string | null = null
  try {
    const storage = await storageFromRow(event, row)
    await storage.put(key, content, { contentType: 'text/plain' })
    steps.push({ step: 'write', ok: true })
    const res = await storage.get(key)
    const text = res ? await res.text() : null
    if (text !== content) throw new Error('Isi file yang dibaca berbeda dengan yang ditulis.')
    steps.push({ step: 'read', ok: true })
    await storage.delete(key)
    if (await storage.head(key)) throw new Error('File uji masih ada setelah dihapus.')
    steps.push({ step: 'delete', ok: true })
    if (storage.kind === 's3') {
      if (!await corsAllows(storage, origin)) throw new Error(`CORS bucket belum mengizinkan upload dari ${origin}.`)
      steps.push({ step: 'cors', ok: true })
    }
  }
  catch (err) {
    error = err instanceof Error ? err.message.slice(0, 300) : 'Gagal menghubungi penyimpanan.'
    const failed = (['write', 'read', 'delete', 'cors'] as const)[steps.length]
    if (failed) steps.push({ step: failed, ok: false })
  }

  const now = Date.now()
  await getDb(event).update(storageConfigs)
    .set(error ? { status: 'error', lastError: error, verifiedAt: null } : { status: 'ok', lastError: null, verifiedAt: now })
    .where(eq(storageConfigs.workspaceId, ctx.workspace.id))
  const hint = error ? storageErrorHint(error) : null
  return { ok: !error, steps, error, hint, corsPolicy: hint === 'cors' ? corsPolicy(origin) : null }
})
