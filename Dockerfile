# Stage 1: Build shared, web, and server
FROM node:24-slim AS builder

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

RUN pnpm --filter @pocket-note/shared build \
  && pnpm --filter @pocket-note/web build \
  && pnpm --filter @pocket-note/server build

# Prune devDependencies for minimal runtime
RUN pnpm --filter @pocket-note/server --prod --legacy deploy /app/deploy

# Stage 2: Minimal production runtime
FROM node:24-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3080
ENV DATA_DIR=/app/data
ENV STATIC_DIR=/app/public

COPY --from=builder /app/deploy ./
COPY --from=builder /app/apps/web/dist ./public

RUN mkdir -p /app/data/uploads

EXPOSE 3080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
