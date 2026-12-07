#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

# Reset a password from inside the container: docker compose exec posmed reset-password <email> [--disable-2fa]
set -e
. /usr/local/lib/posmed-secrets.sh
exec node /app/.output/server/reset-password.mjs "$@"
