# syntax=docker/dockerfile:1.6

FROM node:20-alpine AS base
WORKDIR /app

FROM base AS deps
RUN corepack enable
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml turbo.json ./
COPY backend/package.json backend/package.json
RUN pnpm fetch

FROM base AS builder
COPY --from=deps /app/ ./
COPY . .
RUN corepack enable && pnpm install --offline --strict-peer-dependencies
RUN pnpm turbo run build --filter=backend

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
CMD ["node", "dist/main.js"]
