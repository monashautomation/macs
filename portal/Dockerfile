# syntax=docker/dockerfile:1.7
# Renovate pins these base images by digest.
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
# @monashautomation/ui is a tarball of a pinned MA-App-UI commit (public repo),
# so the install needs neither git nor credentials.
COPY package.json pnpm-lock.yaml ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# The app has no public/ folder today; the runner stage copies one regardless.
RUN pnpm prisma generate && pnpm build && mkdir -p public

# Prisma CLI, same version as the app, in its own folder for the migration init container.
FROM base AS migrator
COPY --from=deps /app/node_modules/prisma/package.json /tmp/prisma-package.json
# The overrides lift two of the CLI's own dependencies to releases without known
# high-severity advisories (the image scan fails on fixable ones). Drop an
# override once Prisma depends on a fixed version itself.
RUN mkdir /migrator && cd /migrator && \
    printf '{"private":true,"dependencies":{"prisma":"%s"},"overrides":{"deepmerge-ts":"8.0.0","effect":"3.22.1"}}\n' \
      "$(node -p "require('/tmp/prisma-package.json').version")" > package.json && \
    npm install --omit=dev --no-audit --no-fund

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Take the base image's pending security updates, and remove npm, corepack and
# yarn: nothing runs them at runtime, and their bundled dependencies are the
# bulk of what the image scan reports.
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg && \
    addgroup -S -g 1001 app && adduser -S -u 1001 -G app app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/prisma ./prisma
COPY --from=migrator --chown=app:app /migrator /app/migrator
USER app
# 3000: the app. 3001: websocket relay for VM consoles (see README).
EXPOSE 3000 3001
# App: default. Migrations (init container):
#   node migrator/node_modules/prisma/build/index.js migrate deploy --schema prisma/schema.prisma
CMD ["node", "server.js"]
