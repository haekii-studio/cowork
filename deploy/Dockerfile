# Den 단일 앱 컨테이너(NestJS API + Remote MCP + 정적 웹/PWA) 멀티스테이지 빌드
FROM node:24-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

# 1. 프론트엔드 빌드 (web/)
FROM base AS web-builder
WORKDIR /build/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

# 2. 백엔드 빌드 (server/)
FROM base AS server-builder
WORKDIR /build/server
COPY server/package.json server/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY server/ ./
RUN pnpm build
RUN pnpm prune --prod

# 3. 최종 런타임 이미지
FROM node:24-slim AS runtime
WORKDIR /app

# 공개 피드 단방향 수집(git clone)을 위한 최소 git 설치
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3000
ENV DEN_STATIC_DIR=/app/public

COPY --from=server-builder /build/server/package.json ./package.json
COPY --from=server-builder /build/server/node_modules ./node_modules
COPY --from=server-builder /build/server/dist ./dist
COPY --from=server-builder /build/server/drizzle ./drizzle
COPY --from=web-builder /build/web/dist ./public

RUN mkdir -p /app/data/sync-cache /app/data/uploads /app/data/blobs && chown -R node:node /app/data
USER node

EXPOSE 3000
CMD ["sh", "-c", "node dist/shared/persistence/migrate.js && node dist/main.js"]
