// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import { PHOTO_MAX_COUNT, igRatioOk, type PhotoFit } from '#shared/photos'

// Photo list for the composer's Foto mode: converts to JPEG and uploads as soon as a photo is picked, keeps the
// Instagram fit choice per photo, then builds and uploads the Instagram version on save.

export interface PhotoDraft {
  key: string
  // The uploaded original JPEG, as an object URL for the preview.
  url: string
  width: number
  height: number
  uploadId: string | null
  uploading: boolean
  error: string
  fit: PhotoFit
  // Crop position from 0 to 1, 0.5 is centered.
  pos: number
  color: string
  igUploadId: string | null
  // Settings used for the last Instagram version, so it isn't uploaded again when nothing changed.
  igFor: string | null
}

export const PAD_COLORS = ['#ffffff', '#111111'] as const

export function usePhotoDrafts() {
  const { t } = useI18n()
  const { parse } = useApiError()
  const photos = ref<PhotoDraft[]>([])
  const selected = ref(0)
  const uploading = computed(() => photos.value.some(p => p.uploading))
  let seq = 0

  async function add(files: File[]) {
    const room = PHOTO_MAX_COUNT - photos.value.length
    const list = files.filter(f => f.type.startsWith('image/')).slice(0, Math.max(0, room))
    const start = photos.value.length
    for (const file of list) {
      const draft = reactive<PhotoDraft>({ key: `p${++seq}`, url: '', width: 0, height: 0, uploadId: null, uploading: true, error: '', fit: 'original', pos: 0.5, color: PAD_COLORS[0], igUploadId: null, igFor: null })
      photos.value.push(draft)
      try {
        const original = await photoOriginal(file)
        draft.url = URL.createObjectURL(original.blob)
        draft.width = original.width
        draft.height = original.height
        // Outside Instagram's limits: crop by default, the user can change it in the panel.
        draft.fit = igRatioOk(original.width, original.height) ? 'original' : 'crop'
        const res = await $fetch<{ id: string }>('/api/uploads/photo', { method: 'POST', body: original.blob, headers: { 'content-type': 'image/jpeg' } })
        draft.uploadId = res.id
      }
      catch (err) {
        draft.error = err instanceof Error && err.message === 'image_encode' ? t('photos.errors.decode') : (parse(err).fields.photo || parse(err).message || t('photos.errors.decode'))
      }
      finally {
        draft.uploading = false
      }
    }
    if (list.length) selected.value = start
    return files.length - list.length
  }

  function remove(i: number) {
    const [p] = photos.value.splice(i, 1)
    if (p?.url) URL.revokeObjectURL(p.url)
    selected.value = Math.min(selected.value, Math.max(0, photos.value.length - 1))
  }

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= photos.value.length) return
    const [p] = photos.value.splice(from, 1)
    photos.value.splice(to, 0, p!)
    selected.value = to
  }

  // Fit choice. applyAll uses the same choice for every photo that's outside the limits.
  function setFit(i: number, fit: PhotoFit, applyAll: boolean) {
    const targets = applyAll && !igRatioOk(photos.value[i]!.width, photos.value[i]!.height)
      ? photos.value.filter(p => !igRatioOk(p.width, p.height))
      : [photos.value[i]!]
    for (const p of targets) p.fit = fit
  }

  // Builds and uploads any Instagram versions that don't exist yet. A failure here fails the save, because Instagram
  // rejects the photo without that version.
  async function prepareInstagram() {
    for (const p of photos.value) {
      if (p.fit !== 'crop' && p.fit !== 'pad') continue
      const want = `${p.fit}|${p.pos.toFixed(3)}|${p.color}`
      if (p.igUploadId && p.igFor === want) continue
      const blob = await photoForInstagram(p.url, p.width, p.height, p.fit, p.pos, p.color)
      const res = await $fetch<{ id: string }>('/api/uploads/photo', { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } })
      p.igUploadId = res.id
      p.igFor = want
    }
  }

  const payload = computed(() => photos.value.filter(p => p.uploadId).map(p => ({
    uploadId: p.uploadId!,
    igUploadId: p.fit === 'crop' || p.fit === 'pad' ? p.igUploadId : null,
    fit: p.fit,
  })))

  // Skip Instagram if any photo chose "Lewati", since an Instagram carousel has to include every photo.
  const instagramSkipped = computed(() => photos.value.some(p => p.fit === 'skip'))

  onBeforeUnmount(() => {
    for (const p of photos.value) if (p.url) URL.revokeObjectURL(p.url)
  })

  return { photos, selected, uploading, add, remove, move, setFit, prepareInstagram, payload, instagramSkipped }
}
