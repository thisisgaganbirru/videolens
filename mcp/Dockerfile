# syntax=docker/dockerfile:1
# check=error=true

# The online MCP server (docs/mcp-online.md). The local one is installed from
# source and never uses this file. Same base and rules as frontend/Dockerfile:
# a literal digest on the FROM line, for Dependabot, and the major of /.nvmrc,
# which CI checks.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base

FROM base AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM base AS runner

LABEL org.opencontainers.image.title="VideoLens MCP" \
      org.opencontainers.image.description="VideoLens MCP server for Claude, online" \
      org.opencontainers.image.source="https://github.com/thisisgaganbirru/videolens" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080

# Same security floors as frontend/Dockerfile; raise them together.
RUN apk add --no-cache --upgrade 'openssl>=3.5.7-r0' 'zlib>=1.3.2-r1' \
        'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32' \
    && rm -rf /usr/local/lib/node_modules/npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["node", "dist/online/main.js"]
