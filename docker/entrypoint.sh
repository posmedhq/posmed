#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

# Posmed image entrypoint: prepares secrets and the data folder, then starts the server.
set -e
mkdir -p /data/media
. /usr/local/lib/posmed-secrets.sh
exec "$@"
