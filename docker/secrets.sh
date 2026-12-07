# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Akhul Syaifudin <akhul.syaifudin@gmail.com>

# Read by the entrypoint and the reset-password command. PASSWORD_PEPPER and ENCRYPTION_KEY are required and must
# never change once there is data. If they are not set via env, they are generated once on first run and stored in
# /data, so they get backed up along with the database. Losing this file means losing every password and social
# account token.
SECRETS_FILE=/data/.posmed-secrets
if [ -z "$PASSWORD_PEPPER" ] || [ -z "$ENCRYPTION_KEY" ]; then
  if [ ! -f "$SECRETS_FILE" ]; then
    umask 077
    node -e "const r = () => require('crypto').randomBytes(32).toString('base64'); console.log('PASSWORD_PEPPER=' + r()); console.log('ENCRYPTION_KEY=' + r())" > "$SECRETS_FILE"
    echo "[posmed] PASSWORD_PEPPER dan ENCRYPTION_KEY dibuat di $SECRETS_FILE. Backup folder /data, termasuk file ini."
  fi
  while IFS='=' read -r name value; do
    case "$name" in
      PASSWORD_PEPPER) if [ -z "$PASSWORD_PEPPER" ]; then PASSWORD_PEPPER="$value"; fi ;;
      ENCRYPTION_KEY) if [ -z "$ENCRYPTION_KEY" ]; then ENCRYPTION_KEY="$value"; fi ;;
    esac
  done < "$SECRETS_FILE"
  export PASSWORD_PEPPER ENCRYPTION_KEY
fi
