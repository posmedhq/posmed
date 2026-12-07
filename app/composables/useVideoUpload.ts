// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Uploads a video straight to workspace storage: request permission, send the file (single URL, multipart, or to the
// server disk through Posmed), then complete so the server reads the MP4 header and checks it against each platform's
// limits.
export interface UploadedVideo {
  id: string
  filename: string
  sizeBytes: number
  status: 'pending' | 'ready' | 'invalid'
  info: {
    durationSec: number | null
    fastStart: boolean
    fragmented: boolean
    video: { codec: string, width: number, height: number, rotation: number, fps: number | null } | null
    audio: { codec: string } | null
  } | null
  checks: Record<string, { ok: boolean, reasons: ({ code: string } & Record<string, string | number>)[], notes?: ({ code: string } & Record<string, string | number>)[] }> | null
  errorCode: string | null
}

interface Plan {
  id: string
  mode: 'single' | 'multipart' | 'local'
  url?: string
  method: 'PUT'
  headers: Record<string, string>
  parts?: { partNumber: number, url: string }[]
  partSize?: number
}

// PUT through XHR so we can read progress. Returns the ETag for multipart.
function put(url: string, body: Blob, headers: Record<string, string>, onProgress: (loaded: number) => void, credentials: boolean, live: Set<XMLHttpRequest>): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    live.add(xhr)
    xhr.onloadend = () => live.delete(xhr)
    xhr.onabort = () => reject(new Error('upload_cancelled'))
    xhr.open('PUT', url)
    xhr.withCredentials = credentials
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = e => onProgress(e.loaded)
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.getResponseHeader('etag') ?? '') : reject(new Error(`upload_http_${xhr.status}`))
    xhr.onerror = () => reject(new Error('upload_network'))
    xhr.send(body)
  })
}

export function useVideoUpload() {
  const progress = ref(0)
  const uploading = ref(false)
  // The upload being sent, so a page that's left can stop it and delete what already arrived.
  const currentId = ref<string | null>(null)
  const live = new Set<XMLHttpRequest>()

  async function upload(file: File): Promise<UploadedVideo> {
    uploading.value = true
    progress.value = 0
    try {
      const plan = await $fetch<Plan>('/api/uploads', { method: 'POST', body: { filename: file.name, size: file.size, contentType: file.type || 'video/mp4' } })
      currentId.value = plan.id
      let body: Record<string, unknown> = {}
      if (plan.mode === 'multipart') {
        const loaded = new Map<number, number>()
        const report = () => {
          progress.value = Math.round(([...loaded.values()].reduce((a, b) => a + b, 0) / file.size) * 100)
        }
        const queue = [...plan.parts!]
        const done: { partNumber: number, etag: string }[] = []
        // Three parts at a time, fast enough without choking slow connections.
        await Promise.all(Array.from({ length: 3 }, async () => {
          for (let part = queue.shift(); part; part = queue.shift()) {
            const start = (part.partNumber - 1) * plan.partSize!
            const etag = await put(part.url, file.slice(start, start + plan.partSize!), {}, (n) => {
              loaded.set(part!.partNumber, n)
              report()
            }, false, live)
            if (!etag) throw new Error('upload_no_etag')
            done.push({ partNumber: part.partNumber, etag })
          }
        }))
        body = { parts: done }
      }
      else {
        await put(plan.url!, file, plan.headers, (n) => {
          progress.value = Math.round((n / file.size) * 100)
        }, plan.mode === 'local', live)
      }
      progress.value = 100
      const res = await $fetch<{ upload: UploadedVideo }>(`/api/uploads/${plan.id}/complete` as string, { method: 'POST', body })
      return res.upload
    }
    finally {
      uploading.value = false
      currentId.value = null
    }
  }

  // Stops the transfer in progress. The caller deletes the upload row, which also aborts a multipart upload.
  function cancel() {
    for (const xhr of live) xhr.abort()
    live.clear()
  }

  async function remove(id: string) {
    await $fetch(`/api/uploads/${id}` as string, { method: 'DELETE' })
  }

  return { upload, remove, cancel, currentId, progress, uploading }
}
