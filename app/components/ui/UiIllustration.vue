<!--
  SPDX-License-Identifier: AGPL-3.0-or-later
  Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>
-->

<script setup lang="ts">
// Flat empty state illustrations in Posmed's own palette (Posmed Brand design system: illustrations only in empty
// states). Colors come from token classes, so dark mode works. Decorative only, hidden from screen readers.
export type IllustrationName = 'video' | 'accounts' | 'brands' | 'schedule' | 'notifications' | 'history'
defineProps<{ name: IllustrationName }>()
</script>

<template>
  <svg
    viewBox="0 0 160 112"
    class="h-28 w-40"
    fill="none"
    aria-hidden="true"
  >
    <!-- Same soft background for every illustration. -->
    <ellipse
      cx="80"
      cy="100"
      rx="58"
      ry="7"
      class="fill-box"
    />

    <g v-if="name === 'video'">
      <rect
        x="56"
        y="6"
        width="48"
        height="88"
        rx="9"
        class="fill-surface stroke-line"
        stroke-width="2"
      />
      <rect
        x="61"
        y="13"
        width="38"
        height="72"
        rx="5"
        class="fill-accent-soft"
      />
      <path
        d="M74 39v18l15-9z"
        class="fill-accent"
      />
      <rect
        x="65"
        y="72"
        width="22"
        height="3"
        rx="1.5"
        class="fill-accent"
        opacity=".45"
      />
      <circle
        cx="36"
        cy="34"
        r="10"
        class="fill-yt-bg"
      />
      <path
        d="M33 30v8l7-4z"
        class="fill-yt"
      />
      <circle
        cx="126"
        cy="28"
        r="9"
        class="fill-ig-bg"
      />
      <rect
        x="121.5"
        y="23.5"
        width="9"
        height="9"
        rx="2.5"
        class="stroke-ig"
        stroke-width="1.6"
      />
      <circle
        cx="128"
        cy="66"
        r="10"
        class="fill-tt-bg"
      />
      <path
        d="M129 60v9a3 3 0 1 1-2.5-3"
        class="stroke-tt"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      <circle
        cx="32"
        cy="70"
        r="9"
        class="fill-fb-bg"
      />
      <rect
        x="28"
        y="66"
        width="8"
        height="8"
        rx="1.5"
        class="fill-fb"
      />
    </g>

    <g v-else-if="name === 'accounts'">
      <path
        d="M80 52L40 30M80 52L122 28M80 52L44 80M80 52L120 80"
        class="stroke-line"
        stroke-width="2"
        stroke-dasharray="3 4"
      />
      <circle
        cx="80"
        cy="52"
        r="17"
        class="fill-accent"
      />
      <path
        d="M73 56a7 7 0 0 1 14 0M80 50a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"
        class="stroke-accent-fg"
        stroke-width="2"
        stroke-linecap="round"
      />
      <circle
        cx="40"
        cy="30"
        r="10"
        class="fill-yt-bg stroke-surface"
        stroke-width="2"
      />
      <circle
        cx="122"
        cy="28"
        r="10"
        class="fill-ig-bg stroke-surface"
        stroke-width="2"
      />
      <circle
        cx="44"
        cy="80"
        r="10"
        class="fill-tt-bg stroke-surface"
        stroke-width="2"
      />
      <circle
        cx="120"
        cy="80"
        r="10"
        class="fill-fb-bg stroke-surface"
        stroke-width="2"
      />
      <circle
        cx="40"
        cy="30"
        r="3.5"
        class="fill-yt"
      />
      <circle
        cx="122"
        cy="28"
        r="3.5"
        class="fill-ig"
      />
      <circle
        cx="44"
        cy="80"
        r="3.5"
        class="fill-tt"
      />
      <circle
        cx="120"
        cy="80"
        r="3.5"
        class="fill-fb"
      />
    </g>

    <g v-else-if="name === 'brands'">
      <rect
        x="40"
        y="14"
        width="80"
        height="26"
        rx="7"
        class="fill-box"
      />
      <rect
        x="34"
        y="30"
        width="92"
        height="28"
        rx="7"
        class="fill-accent-soft"
      />
      <rect
        x="28"
        y="48"
        width="104"
        height="40"
        rx="8"
        class="fill-surface stroke-line"
        stroke-width="2"
      />
      <circle
        cx="46"
        cy="68"
        r="9"
        class="fill-accent"
      />
      <rect
        x="62"
        y="60"
        width="40"
        height="5"
        rx="2.5"
        class="fill-fg"
        opacity=".75"
      />
      <rect
        x="62"
        y="71"
        width="28"
        height="4"
        rx="2"
        class="fill-muted"
        opacity=".5"
      />
      <circle
        cx="112"
        cy="68"
        r="4"
        class="fill-yt"
      />
      <circle
        cx="121"
        cy="68"
        r="4"
        class="fill-ig"
      />
    </g>

    <g v-else-if="name === 'schedule'">
      <rect
        x="34"
        y="12"
        width="92"
        height="80"
        rx="9"
        class="fill-surface stroke-line"
        stroke-width="2"
      />
      <path
        d="M34 21a9 9 0 0 1 9-9h74a9 9 0 0 1 9 9v9H34z"
        class="fill-accent"
      />
      <g class="fill-box">
        <rect
          x="44"
          y="40"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="63"
          y="40"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="101"
          y="40"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="44"
          y="58"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="82"
          y="58"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="101"
          y="58"
          width="14"
          height="11"
          rx="3"
        />
        <rect
          x="63"
          y="76"
          width="14"
          height="8"
          rx="3"
        />
      </g>
      <rect
        x="82"
        y="40"
        width="14"
        height="11"
        rx="3"
        class="fill-accent-soft stroke-accent"
        stroke-width="1.5"
      />
      <rect
        x="63"
        y="58"
        width="14"
        height="11"
        rx="3"
        class="fill-accent-soft"
      />
      <circle
        cx="124"
        cy="84"
        r="14"
        class="fill-surface stroke-accent"
        stroke-width="2.5"
      />
      <path
        d="M124 77v7l5 3"
        class="stroke-accent"
        stroke-width="2.5"
        stroke-linecap="round"
      />
    </g>

    <g v-else-if="name === 'notifications'">
      <path
        d="M58 70V50a22 22 0 0 1 44 0v20l7 8H51z"
        class="fill-accent-soft stroke-accent"
        stroke-width="2.5"
        stroke-linejoin="round"
      />
      <path
        d="M73 84a7 7 0 0 0 14 0"
        class="stroke-accent"
        stroke-width="2.5"
        stroke-linecap="round"
      />
      <circle
        cx="101"
        cy="30"
        r="9"
        class="fill-ok stroke-surface"
        stroke-width="2.5"
      />
      <path
        d="M97 30l3 3 5-6"
        class="stroke-accent-fg"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </g>

    <g v-else>
      <rect
        x="42"
        y="10"
        width="70"
        height="84"
        rx="8"
        class="fill-surface stroke-line"
        stroke-width="2"
      />
      <g class="fill-box">
        <rect
          x="52"
          y="24"
          width="50"
          height="6"
          rx="3"
        />
        <rect
          x="52"
          y="38"
          width="40"
          height="6"
          rx="3"
        />
        <rect
          x="52"
          y="52"
          width="46"
          height="6"
          rx="3"
        />
        <rect
          x="52"
          y="66"
          width="30"
          height="6"
          rx="3"
        />
      </g>
      <circle
        cx="112"
        cy="74"
        r="16"
        class="fill-accent-soft stroke-accent"
        stroke-width="2.5"
      />
      <path
        d="M112 66v8l5 3"
        class="stroke-accent"
        stroke-width="2.5"
        stroke-linecap="round"
      />
    </g>
  </svg>
</template>
