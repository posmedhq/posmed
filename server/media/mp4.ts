// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Reads duration, frame size, codec, fps and rotation from the MP4 header without ffmpeg and without downloading the
// whole file. Only top-level boxes and moov are read, mdat is skipped, so a few KB over HTTP Range is enough.
// Uses Uint8Array so it runs on Workers and Node.

export interface ByteReader {
  size: number
  // Returns as many bytes as are available from offset, may be shorter at the end of the file.
  readAt: (offset: number, length: number) => Promise<Uint8Array>
}

export interface Mp4Info {
  brand: string
  fastStart: boolean
  fragmented: boolean
  durationSec: number | null
  video: { codec: string, width: number, height: number, rotation: number, fps: number | null } | null
  audio: { codec: string } | null
  sizeBytes: number
}

export class Mp4Error extends Error {
  constructor(public code: 'not_mp4' | 'no_moov' | 'truncated' | 'corrupt' | 'moov_too_large', message: string) {
    super(message)
  }
}

const MAX_MOOV = 32 * 1024 * 1024
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'mvex'])
const CODECS: Record<string, string> = { avc1: 'h264', avc3: 'h264', hvc1: 'h265', hev1: 'h265', vp09: 'vp9', av01: 'av1' }

const latin1 = (buf: Uint8Array, start: number, end: number) => String.fromCharCode(...buf.subarray(start, end))
const view = (buf: Uint8Array) => new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
const u32 = (buf: Uint8Array, pos: number) => view(buf).getUint32(pos)
const u64 = (buf: Uint8Array, pos: number) => Number(view(buf).getBigUint64(pos))
const fixed16 = (buf: Uint8Array, pos: number) => view(buf).getInt32(pos) / 65536

function boxHeader(buf: Uint8Array, pos: number) {
  if (pos + 8 > buf.length) return null
  let size = u32(buf, pos)
  const type = latin1(buf, pos + 4, pos + 8)
  let header = 8
  if (size === 1) {
    if (pos + 16 > buf.length) return null
    size = u64(buf, pos + 8)
    header = 16
  }
  return { size, type, header }
}

// Top-level boxes without reading their contents, so a large mdat gets skipped.
async function topLevel(reader: ByteReader) {
  const boxes: { type: string, offset: number, size: number, header: number }[] = []
  let pos = 0
  while (pos < reader.size) {
    const head = await reader.readAt(pos, 16)
    const h = boxHeader(head, 0)
    if (pos === 0 && h?.type !== 'ftyp') throw new Mp4Error('not_mp4', 'Bukan file MP4, box pertama bukan ftyp.')
    if (!h) throw new Mp4Error('corrupt', `Header box rusak di byte ${pos}.`)
    const size = h.size === 0 ? reader.size - pos : h.size
    if (size < h.header) throw new Mp4Error('corrupt', `Ukuran box ${h.type} tidak valid di byte ${pos}.`)
    boxes.push({ type: h.type, offset: pos, size, header: h.header })
    pos += size
  }
  if (pos > reader.size) throw new Mp4Error('truncated', 'File terpotong, box terakhir melewati akhir file.')
  return boxes
}

function* children(buf: Uint8Array, start: number, end: number) {
  let pos = start
  while (pos + 8 <= end) {
    const h = boxHeader(buf, pos)
    if (!h || h.size < h.header || pos + h.size > end) throw new Mp4Error('corrupt', `Box rusak di dalam moov, byte ${pos}.`)
    yield { type: h.type, start: pos + h.header, end: pos + h.size }
    pos += h.size
  }
}

function readFullTimes(buf: Uint8Array, start: number) {
  if (buf[start] === 1) return { timescale: u32(buf, start + 20), duration: u64(buf, start + 24) }
  return { timescale: u32(buf, start + 12), duration: u32(buf, start + 16) }
}

function parseTkhd(buf: Uint8Array, start: number) {
  const base = buf[start] === 1 ? start + 4 + 32 : start + 4 + 20
  const matrix = base + 16
  const a = fixed16(buf, matrix)
  const b = fixed16(buf, matrix + 4)
  const rotation = ((Math.round((Math.atan2(b, a) * 180) / Math.PI) % 360) + 360) % 360
  return { width: Math.round(fixed16(buf, matrix + 36)), height: Math.round(fixed16(buf, matrix + 40)), rotation }
}

// Object type 0x40 in esds means AAC.
function aacFromEsds(buf: Uint8Array, start: number, end: number) {
  for (let i = start; i < end - 1; i++) {
    if (buf[i] === 0x04) {
      let j = i + 1
      while (j < end && (buf[j]! & 0x80)) j++
      return buf[j + 1] === 0x40
    }
  }
  return false
}

function parseStsd(buf: Uint8Array, start: number, end: number) {
  const entry = start + 8
  const fourcc = latin1(buf, entry + 4, entry + 8)
  let aac = false
  if (fourcc === 'mp4a') {
    for (const c of children(buf, entry + 8 + 28, Math.min(end, entry + u32(buf, entry)))) {
      if (c.type === 'esds') aac = aacFromEsds(buf, c.start + 4, c.end)
    }
  }
  return { fourcc, aac }
}

// Most common frame interval, so fps isn't thrown off by a gap at the end of the track.
function readStts(buf: Uint8Array, start: number) {
  const count = u32(buf, start + 4)
  let samples = 0
  let delta = 0
  let most = 0
  for (let i = 0; i < count; i++) {
    const n = u32(buf, start + 8 + i * 8)
    const d = u32(buf, start + 12 + i * 8)
    samples += n
    if (n > most) {
      most = n
      delta = d
    }
  }
  return { samples, delta }
}

interface Track {
  width?: number
  height?: number
  rotation?: number
  timescale?: number
  duration?: number
  handler?: string
  fourcc?: string
  aac?: boolean
  samples?: number
  delta?: number
}

interface Walk {
  timescale?: number
  duration?: number
  fragmentDuration?: number
  fragmented?: boolean
  tracks: Track[]
}

function walk(buf: Uint8Array, start: number, end: number, out: Walk, track: Track | null) {
  for (const box of children(buf, start, end)) {
    if (box.type === 'mvhd') {
      Object.assign(out, readFullTimes(buf, box.start))
    }
    else if (box.type === 'mehd') {
      out.fragmentDuration = buf[box.start] === 1 ? u64(buf, box.start + 4) : u32(buf, box.start + 4)
    }
    else if (box.type === 'trex') {
      out.fragmented = true
    }
    else if (box.type === 'trak') {
      const t: Track = {}
      walk(buf, box.start, box.end, out, t)
      out.tracks.push(t)
    }
    else if (track && box.type === 'tkhd') {
      Object.assign(track, parseTkhd(buf, box.start))
    }
    else if (track && box.type === 'mdhd') {
      Object.assign(track, readFullTimes(buf, box.start))
    }
    else if (track && box.type === 'hdlr') {
      track.handler = latin1(buf, box.start + 8, box.start + 12)
    }
    else if (track && box.type === 'stsd') {
      Object.assign(track, parseStsd(buf, box.start, box.end))
    }
    else if (track && box.type === 'stts') {
      Object.assign(track, readStts(buf, box.start))
    }
    else if (CONTAINERS.has(box.type)) {
      walk(buf, box.start, box.end, out, track)
    }
  }
}

export async function probeMp4(reader: ByteReader): Promise<Mp4Info> {
  const boxes = await topLevel(reader)
  const ftyp = boxes.find(b => b.type === 'ftyp')
  const moov = boxes.find(b => b.type === 'moov')
  if (!ftyp) throw new Mp4Error('not_mp4', 'Bukan file MP4, box ftyp tidak ada.')
  if (!moov) throw new Mp4Error('no_moov', 'Box moov tidak ada, file belum selesai ditulis atau rusak.')
  if (moov.size > MAX_MOOV) throw new Mp4Error('moov_too_large', `Box moov terlalu besar (${moov.size} byte).`)
  const brand = latin1(await reader.readAt(ftyp.offset + ftyp.header, 4), 0, 4)
  const buf = await reader.readAt(moov.offset, moov.size)
  if (buf.length < moov.size) throw new Mp4Error('truncated', 'File terpotong di dalam moov.')
  const out: Walk = { tracks: [] }
  walk(buf, moov.header, moov.size, out, null)

  const video = out.tracks.find(t => t.handler === 'vide')
  const audio = out.tracks.find(t => t.handler === 'soun')
  const units = out.fragmented && out.fragmentDuration ? out.fragmentDuration : out.duration
  const durationSec = out.timescale && units !== undefined ? units / out.timescale : null
  const rotated = video?.rotation === 90 || video?.rotation === 270
  const mdat = boxes.findIndex(b => b.type === 'mdat')
  return {
    brand,
    fastStart: mdat === -1 || boxes.findIndex(b => b.type === 'moov') < mdat,
    fragmented: Boolean(out.fragmented),
    durationSec: out.fragmented && !out.fragmentDuration ? null : durationSec,
    video: video
      ? {
          codec: CODECS[video.fourcc ?? ''] ?? video.fourcc ?? 'unknown',
          width: (rotated ? video.height : video.width) ?? 0,
          height: (rotated ? video.width : video.height) ?? 0,
          rotation: video.rotation ?? 0,
          fps: video.delta && video.timescale ? Math.round((video.timescale * 100) / video.delta) / 100 : null,
        }
      : null,
    audio: audio ? { codec: audio.fourcc === 'mp4a' ? (audio.aac ? 'aac' : 'mp4a') : audio.fourcc ?? 'unknown' } : null,
    sizeBytes: reader.size,
  }
}

// Per-platform limits. Rejection reasons are codes so they can be translated.
export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'facebook' | 'threads'
export type Reason
  = | { code: 'no_video' }
    | { code: 'codec', value: string }
    | { code: 'ratio', value: string }
    | { code: 'audio', value: string }
    | { code: 'duration_unknown' }
    | { code: 'too_long', max: number }
    | { code: 'too_short', min: number }
    | { code: 'too_large', maxMb: number }
// Non-fatal notes, for example a different upload path.
export type Note = { code: 'facebook_page_video', reelsMax: number }

// Facebook: the video_reels endpoint only takes 3 to 90 seconds. Longer videos go through /{page_id}/videos,
// which accepted a 120-second vertical video and still showed it as a Reel (tested Nov 2026).
// The 240-minute and 10 GB upper limits come from the Video API docs, not tested beyond 2 minutes.
export const FACEBOOK_REELS_MAX_SEC = 90
export const PLATFORM_LIMITS: Record<Platform, { maxSec: number, minSec?: number, maxBytes?: number }> = {
  youtube: { maxSec: 180 },
  facebook: { minSec: 3, maxSec: 240 * 60, maxBytes: 10 * 1024 ** 3 },
  instagram: { maxSec: 900 },
  threads: { maxSec: 300, maxBytes: 1024 ** 3 },
  tiktok: { maxSec: 600 },
}

export type PlatformCheck = { ok: boolean, reasons: Reason[], notes: Note[] }

export function checkPlatforms(info: Mp4Info): Record<Platform, PlatformCheck> {
  const common: Reason[] = []
  if (!info.video) common.push({ code: 'no_video' })
  else {
    if (!['h264', 'h265'].includes(info.video.codec)) common.push({ code: 'codec', value: info.video.codec })
    if (Math.abs(info.video.width / info.video.height - 9 / 16) > 0.01) common.push({ code: 'ratio', value: `${info.video.width}×${info.video.height}` })
  }
  if (info.audio && info.audio.codec !== 'aac') common.push({ code: 'audio', value: info.audio.codec })
  if (info.durationSec === null) common.push({ code: 'duration_unknown' })

  return Object.fromEntries((Object.keys(PLATFORM_LIMITS) as Platform[]).map((platform) => {
    const limit = PLATFORM_LIMITS[platform]
    const reasons = [...common]
    if (info.durationSec !== null) {
      if (info.durationSec > limit.maxSec) reasons.push({ code: 'too_long', max: limit.maxSec })
      if (limit.minSec && info.durationSec < limit.minSec) reasons.push({ code: 'too_short', min: limit.minSec })
    }
    if (limit.maxBytes && info.sizeBytes > limit.maxBytes) reasons.push({ code: 'too_large', maxMb: Math.round(limit.maxBytes / 1024 ** 2) })
    const notes: Note[] = []
    if (platform === 'facebook' && info.durationSec !== null && info.durationSec > FACEBOOK_REELS_MAX_SEC) notes.push({ code: 'facebook_page_video', reelsMax: FACEBOOK_REELS_MAX_SEC })
    return [platform, { ok: reasons.length === 0, reasons, notes }]
  })) as Record<Platform, PlatformCheck>
}
