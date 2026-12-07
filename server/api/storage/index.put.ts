// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { storageConfigs } from '../../db/schema'

// Saves storage settings. An empty access key or secret means keep the current one.
// Any change resets the status to untested until "Tes tulis-baca" runs again.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event, 'owner')
  const body = await readBody<Record<string, unknown>>(event).catch(() => null) ?? {}
  const { input, fields } = parseStorageInput(body, { allowPrivate: readEnv(event, 'POSMED_STORAGE_ALLOW_PRIVATE') === '1' })
  if (!input || Object.keys(fields).length) throw apiError(422, 'invalid_input', { fields })
  if (input.driver === 'local' && isWorkers()) throw apiError(400, 'storage_local_unsupported')

  const existing = await loadStorageRow(event, ctx.workspace.id)
  const key = encryptionKey(event)
  let accessKeyEnc: string | null = null
  let secretKeyEnc: string | null = null
  if (input.driver !== 'local') {
    // The old key is reused only for the same provider, since one provider's key doesn't work at another.
    const keep = existing?.driver === input.driver
    accessKeyEnc = input.accessKeyId ? await encryptSecret(input.accessKeyId, key) : keep ? existing?.accessKeyEnc ?? null : null
    secretKeyEnc = input.secretAccessKey ? await encryptSecret(input.secretAccessKey, key) : keep ? existing?.secretKeyEnc ?? null : null
    const missing: Record<string, string> = {}
    if (!accessKeyEnc) missing.accessKeyId = 'required'
    if (!secretKeyEnc) missing.secretAccessKey = 'required'
    if (Object.keys(missing).length) throw apiError(422, 'invalid_input', { fields: missing })
  }

  const values = {
    driver: input.driver,
    endpoint: input.endpoint,
    region: input.region,
    bucket: input.bucket,
    pathStyle: input.pathStyle,
    accessKeyEnc,
    secretKeyEnc,
    status: 'untested' as const,
    lastError: null,
    verifiedAt: null,
    updatedAt: Date.now(),
  }
  await getDb(event).insert(storageConfigs).values({ workspaceId: ctx.workspace.id, ...values })
    .onConflictDoUpdate({ target: storageConfigs.workspaceId, set: values })
  return { config: await publicStorageView(event, await loadStorageRow(event, ctx.workspace.id)) }
})
