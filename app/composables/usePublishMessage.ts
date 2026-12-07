// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Publish errors and warnings in the reader's language. The server stores a message in Indonesian next to a code,
// fixed messages have a translation under publishErrors.<code>. Messages that carry the platform's own words (a
// YouTube or TikTok reason) have none and are shown as stored, since that detail is what helps.
export function usePublishMessage() {
  const { t, te } = useI18n()
  return (code: string | null | undefined, stored: string | null | undefined) =>
    code && te(`publishErrors.${code}`) ? t(`publishErrors.${code}`) : stored ?? ''
}
