// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

import * as net from 'node:net'

// Node alternates IPv6 and IPv4 attempts (happy eyeballs) with 250 ms per address. On a network with no IPv6
// route and a slowish IPv4 connection, every attempt times out and fails with ETIMEDOUT, for example to
// api.telegram.org. The timeout is loosened so the IPv4 address has time to connect. That setter doesn't
// exist on Workers, so it's skipped there.
export default defineNitroPlugin(() => {
  if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') net.setDefaultAutoSelectFamilyAttemptTimeout(2500)
})
