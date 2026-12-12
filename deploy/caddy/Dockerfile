FROM node:22.21.1-bookworm-slim AS web
RUN npm install --global pnpm@12.16.1
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY app/package.json app/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @mccarriviera/app...
COPY app app
COPY packages/shared packages/shared
COPY tsconfig.base.json ./
RUN pnpm --filter @mccarriviera/app build:web
COPY deploy/caddy/prepare-export.mjs /tmp/prepare-export.mjs
RUN node /tmp/prepare-export.mjs /workspace/app/dist

FROM caddy:2.11.9-alpine AS base
COPY --from=web /workspace/app/dist /srv
COPY deploy/caddy/*.caddy /etc/caddy/

FROM base AS staging
COPY deploy/caddy/Caddyfile.staging /etc/caddy/Caddyfile

FROM base AS local
COPY deploy/caddy/Caddyfile.local /etc/caddy/Caddyfile
