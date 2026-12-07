# Posmed CE untuk Docker: server Node dengan database SQLite (libSQL) dan file di volume /data.
# Build: docker build -t posmed .
# Jalankan: lihat docker-compose.yml.

FROM node:24-slim AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/cli/package.json packages/cli/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN NITRO_PRESET=node-server pnpm exec nuxt build
# Perintah reset password di-bundle jadi satu file, supaya jalan di image tanpa source dan devDependencies.
RUN pnpm exec esbuild scripts/reset-password.mjs --bundle --platform=node --format=esm --target=node24 \
      --external:@libsql/client --outfile=.output/server/reset-password.mjs \
 && mkdir -p .output/server/data && cp server/data/common-passwords.json .output/server/data/

FROM node:24-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    POSMED_DATABASE_URL=file:/data/posmed.db \
    POSMED_STORAGE_DIR=/data/media
WORKDIR /app
COPY --from=build /src/.output ./.output
COPY docker/entrypoint.sh /usr/local/bin/posmed-entrypoint
COPY docker/reset-password.sh /usr/local/bin/reset-password
COPY docker/secrets.sh /usr/local/lib/posmed-secrets.sh
RUN chmod +x /usr/local/bin/posmed-entrypoint /usr/local/bin/reset-password \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["posmed-entrypoint"]
CMD ["node", ".output/server/index.mjs"]
