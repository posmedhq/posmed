// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Shared classes for input, select, and textarea so every form control looks the same.
export function controlClass(invalid?: boolean): string[] {
  return [
    'w-full rounded-control border bg-surface px-3 text-sm text-fg placeholder:text-muted transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
    'disabled:cursor-not-allowed disabled:bg-box disabled:text-muted disabled:hover:border-line',
    invalid ? 'border-bad' : 'border-line hover:border-muted',
  ]
}
