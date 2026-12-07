// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

// Auth state for the app: whether setup is needed, the signed-in user, the active workspace,
// and the Turnstile site key.
export default defineEventHandler(async (event) => {
  const needsSetup = await setupRequired(event)
  const auth = needsSetup ? null : await getAuth(event)
  const list = auth ? await listWorkspaces(getDb(event), auth.user.id) : []
  const requested = getCookie(event, WORKSPACE_COOKIE)
  const workspace = pickWorkspace(list, requested)
  // A cookie pointing at a team that no longer exists (deleted, left, or left over from another server on the same
  // host) is swapped for the team being shown. Without this, every write keeps getting rejected with
  // workspace_changed even after a page reload.
  if (workspace && requested !== workspace.id) setWorkspaceCookie(event, workspace.id)
  return {
    setupRequired: needsSetup,
    user: auth?.user ?? null,
    workspace,
    workspaces: list,
    turnstileSiteKey: turnstileSiteKey(event) ?? null,
    // Email provider configured: forgot-password goes by email and invites are emailed too.
    emailEnabled: !!emailConfig(event),
    // How far ahead a post can be scheduled, for the date picker and card dragging in "Jadwal".
    scheduleHorizonDays: workspace ? await scheduleHorizonDays(event, workspace.id) : null,
    announcement: auth ? await activeAnnouncement(getDb(event)) : null,
    // Sign-in methods besides email and password, for the buttons on the sign-in and sign-up pages.
    sso: { google: !!await googleLoginApp(event) },
  }
})
