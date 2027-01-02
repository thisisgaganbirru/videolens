# syntax=docker/dockerfile:1
# check=error=true

# The base image is declared once, on the literal FROM line below, and every
# other stage inherits it with `FROM base`. It has to be a literal
# `image:tag@sha256:...` on a FROM line, not an ARG default: Dependabot's docker
# parser only matches that shape, so the digest gets a weekly bump PR; behind
# an ARG (`FROM ${NODE_IMAGE}`, until 2026-11) it never did.
# Pin the newest LTS major, never `latest`. The major must match /.nvmrc: CI
# fails the build if they drift (reusable-application-checks.yml). The digest
# cannot move into .nvmrc: it is a content hash, not something derivable from
# a version string.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=s/c8f38ea2-9c6a-40fc-ba16-a249b3108561-/root/.npm,target=/root/.npm \
    npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_API_BASE_URL
# Optional, both inlined at build time (infrastructure/siteOrigin.ts): the
# site's own public origin, and the dev deployment's noindex switch. Declared
# as ARGs so Railway's service variables reach the build stage.
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_NOINDEX
# Optional, both inlined at build time (infrastructure/authSession.ts):
# sign-in is on only when both are set. Public values, never a secret.
# Without these ARGs the service variables never reach the build and every
# sign-in entry stays hidden.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_MCP_URL
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_NOINDEX=$NEXT_PUBLIC_NOINDEX \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_PUBLIC_MCP_URL=$NEXT_PUBLIC_MCP_URL \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS runner

LABEL org.opencontainers.image.title="VideoLens frontend" \
      org.opencontainers.image.description="VideoLens Next.js web application" \
      org.opencontainers.image.source="https://github.com/thisisgaganbirru/videolens" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

WORKDIR /app
ENV HOSTNAME=0.0.0.0 \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000

# CI rebuilds this whole `runner` stage on every build (`no-cache-filters` in
# reusable-security-scan.yml and reusable-container-publish.yml) so a cached
# layer cannot pin openssl below a newer Alpine security fix. Renaming the
# stage means updating both workflows. Each `>=` is a Grype-driven security
# floor (docs/container-workflows.md); busybox, busybox-binsh and ssl_client
# are split from one source package and move together.
RUN apk add --no-cache --upgrade 'openssl>=3.5.7-r0' 'zlib>=1.3.2-r1' \
        'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32' \
    && rm -rf /usr/local/lib/node_modules/npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx

COPY --chown=node:node --from=builder /app/public ./public
COPY --chown=node:node --from=builder /app/.next/standalone ./
COPY --chown=node:node --from=builder /app/.next/static ./.next/static

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["node", "server.js"]
