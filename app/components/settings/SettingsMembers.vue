<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Members and invites of the active workspace. In CE an invite is a link the owner shares themselves,
// since there's no email sending yet. Links are valid for 7 days and only for the invited email.
const { t, locale } = useI18n()
const { workspace, refresh: refreshAuth } = useAuth()
const { parse } = useApiError()
const toast = useToast()

interface Member { userId: string, name: string, email: string, avatarUrl: string | null, role: 'owner' | 'editor', createdAt: number, you: boolean, workspaceOwner: boolean }
interface Invite { id: string, email: string, role: 'owner' | 'editor', expiresAt: number, createdAt: number }

const { data, refresh } = await useFetch<{ members: Member[], invites: Invite[] }>('/api/workspaces/members', { watch: [() => workspace.value?.id] })
const owner = computed(() => workspace.value?.role === 'owner')

const email = ref('')
const role = ref<'editor' | 'owner'>('editor')
const roles = computed(() => [
  { value: 'editor', label: t('workspace.roleOptions.editor') },
  { value: 'owner', label: t('workspace.roleOptions.owner') },
])
const fields = ref<Record<string, string>>({})
const error = ref('')
const creating = ref(false)
const link = ref<{ url: string, email: string, emailed: boolean } | null>(null)
const busy = ref<string | null>(null)
// Inviting happens in a modal. The link is shown there once and goes away when the modal closes.
const inviteOpen = ref(false)
function openInvite() {
  email.value = ''
  role.value = 'editor'
  fields.value = {}
  error.value = ''
  link.value = null
  inviteOpen.value = true
}

async function invite() {
  error.value = ''
  fields.value = {}
  link.value = null
  if (!email.value.trim()) {
    fields.value.email = t('fieldErrors.required')
    return
  }
  creating.value = true
  try {
    const res = await $fetch<{ link: string, emailed: boolean }>('/api/workspaces/invites', { method: 'POST', body: { email: email.value, role: role.value } })
    link.value = { url: res.link, email: email.value.trim().toLowerCase(), emailed: res.emailed }
    email.value = ''
    await refresh()
  }
  catch (err) {
    ({ message: error.value, fields: fields.value } = parse(err))
  }
  finally {
    creating.value = false
  }
}

async function copyLink() {
  if (!link.value) return
  try {
    await navigator.clipboard.writeText(link.value.url)
    toast.show(t('members.copied'), 'ok')
  }
  catch {
    toast.show(t('members.copyFailed'), 'bad')
  }
}

async function cancelInvite(i: Invite) {
  busy.value = i.id
  try {
    await $fetch(`/api/workspaces/invites/${i.id}`, { method: 'DELETE' })
    toast.show(t('members.inviteCancelled'), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = null
  }
}

async function remove(m: Member) {
  busy.value = m.userId
  try {
    const res = await $fetch<{ left: boolean }>(`/api/workspaces/members/${m.userId}`, { method: 'DELETE' })
    if (res.left) {
      await refreshAuth()
      await navigateTo('/')
      toast.show(t('members.left'), 'ok')
      return
    }
    toast.show(t('members.removed', { name: m.name }), 'ok')
    await refresh()
  }
  catch (err) {
    toast.show(parse(err).message, 'bad')
  }
  finally {
    busy.value = null
  }
}

const expiresIn = (ms: number) => relativeTime(ms, locale.value)
</script>

<template>
  <div class="flex flex-col gap-6">
    <AppSettingsPanel
      :title="t('settings.sections.members.title')"
      :sub="t('settings.sections.members.sub')"
      workspace-scope
    >
      <template
        v-if="owner"
        #actions
      >
        <UiButton
          variant="primary"
          icon="lucide:user-plus"
          @click="openInvite"
        >
          {{ t('members.inviteTitle') }}
        </UiButton>
      </template>
      <ul class="-mx-4 -my-4 divide-y divide-line">
        <li
          v-for="m in data?.members"
          :key="m.userId"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
        >
          <UiAvatar
            :name="m.name"
            :src="m.avatarUrl ?? undefined"
            fallback="posmed"
          />
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
              <span class="truncate">{{ m.name }}</span>
              <UiBadge
                v-if="m.you"
                tone="ok"
              >
                {{ t('members.you') }}
              </UiBadge>
            </p>
            <p class="truncate text-xs text-muted">
              {{ m.email }}
            </p>
          </div>
          <!-- On mobile the label and buttons wrap to a second line so the name isn't truncated. -->
          <div class="flex w-full items-center justify-end gap-2 pl-[52px] sm:w-auto sm:pl-0">
            <UiBadge :tone="m.role === 'owner' ? 'accent' : 'neutral'">
              {{ m.workspaceOwner ? t('members.creator') : t(`workspace.roles.${m.role}`) }}
            </UiBadge>
            <UiButton
              v-if="!m.workspaceOwner && (owner || m.you)"
              size="sm"
              :variant="m.you ? 'secondary' : 'danger'"
              :loading="busy === m.userId"
              @click="remove(m)"
            >
              {{ m.you ? t('members.leave') : t('members.remove') }}
            </UiButton>
          </div>
        </li>
      </ul>
    </AppSettingsPanel>

    <AppSettingsPanel
      v-if="owner && data?.invites.length"
      :title="t('members.pending')"
      :sub="t('members.inviteSub')"
    >
      <!-- Rows run edge to edge like the member list above, so the card isn't padded twice. -->
      <div>
        <ul class="-mx-4 -my-4 divide-y divide-line">
          <li
            v-for="i in data.invites"
            :key="i.id"
            class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
          >
            <Icon
              name="lucide:mail"
              class="size-4 text-muted"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm">
                {{ i.email }}
              </p>
              <p class="text-xs text-muted">
                {{ t(`workspace.roles.${i.role}`) }} · {{ t('members.expires', { time: expiresIn(i.expiresAt) }) }}
              </p>
            </div>
            <UiButton
              size="sm"
              variant="ghost"
              :loading="busy === i.id"
              @click="cancelInvite(i)"
            >
              {{ t('members.cancelInvite') }}
            </UiButton>
          </li>
        </ul>
      </div>
    </AppSettingsPanel>

    <UiModal
      v-model:open="inviteOpen"
      :title="t('members.inviteTitle')"
    >
      <div
        v-if="link"
        class="flex flex-col gap-2"
      >
        <p class="text-[13px] font-medium">
          {{ link.emailed ? t('members.linkEmailed', { email: link.email }) : t('members.linkReady', { email: link.email }) }}
        </p>
        <div class="flex gap-2">
          <UiInput
            :model-value="link.url"
            readonly
            class="tech text-xs"
            :aria-label="t('members.linkLabel')"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <UiButton
            icon="lucide:copy"
            @click="copyLink"
          >
            {{ t('members.copy') }}
          </UiButton>
        </div>
        <p class="text-xs text-muted">
          {{ t('members.linkNote') }}
        </p>
      </div>
      <div
        v-else
        class="flex flex-col gap-4"
      >
        <UiBanner
          v-if="error"
          tone="bad"
        >
          {{ error }}
        </UiBanner>
        <form
          id="invite-form"
          class="flex flex-col gap-4"
          novalidate
          @submit.prevent="invite"
        >
          <UiField
            :label="t('auth.email')"
            :error="fields.email"
          >
            <template #default="{ id, invalid, describedBy }">
              <UiInput
                :id="id"
                v-model="email"
                type="email"
                inputmode="email"
                :placeholder="t('auth.emailPlaceholder')"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
            </template>
          </UiField>
          <UiField
            :label="t('members.role')"
          >
            <template #default="{ id }">
              <UiSelect
                :id="id"
                v-model="role"
                :options="roles"
              />
            </template>
          </UiField>
        </form>
        <p class="text-xs text-muted">
          {{ t('members.roleHelp') }}
        </p>
      </div>
      <template #footer>
        <template v-if="link">
          <UiButton
            variant="primary"
            @click="inviteOpen = false"
          >
            {{ t('common.done') }}
          </UiButton>
        </template>
        <template v-else>
          <UiButton @click="inviteOpen = false">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton
            type="submit"
            form="invite-form"
            variant="primary"
            icon="lucide:link"
            :loading="creating"
          >
            {{ t('members.createLink') }}
          </UiButton>
        </template>
      </template>
    </UiModal>
  </div>
</template>
