// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// The user's workspaces and the currently active one.
export default defineEventHandler(async (event) => {
  const ctx = await requireWorkspace(event)
  return { current: ctx.workspace, workspaces: ctx.workspaces }
})
