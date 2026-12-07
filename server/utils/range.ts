// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Parses a single-range Range header (bytes=start-end, bytes=start-, bytes=-suffix) for serving video
// from disk. Open-ended ranges are capped at `chunk` bytes so the video player fetches in pieces.
// null means no Range, 'invalid' means the range is outside the file size (416).
export function parseRange(header: string | undefined, size: number, chunk = 8 * 1024 * 1024): { start: number, end: number } | null | 'invalid' {
  if (!header) return null
  const m = header.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2])) return 'invalid'
  let start: number
  let end: number
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  }
  else {
    start = Number(m[1])
    end = m[2] ? Math.min(Number(m[2]), size - 1) : Math.min(start + chunk - 1, size - 1)
  }
  if (start >= size || end < start) return 'invalid'
  return { start, end }
}
