# ============================================
# DEVELOPMENT STAGE - Fast, Hot Reload
# ============================================
FROM node:22-alpine AS dev

WORKDIR /app
RUN corepack enable

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Install deps (cached)
RUN pnpm install --frozen-lockfile

# Copy app
COPY . .

EXPOSE 3000
ENV APP_ENV=dev

CMD ["pnpm", "run", "dev"]

# ============================================
# BUILD STAGE - Compile Application
# ============================================
FROM node:22-alpine AS builder

WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Install deps
RUN pnpm install --frozen-lockfile

# Copy app
COPY . .

# Build Next.js
RUN pnpm run build

# ============================================
# PRODUCTION STAGE - Minimal, Optimized
# ============================================
FROM node:22-alpine AS prod

WORKDIR /app
RUN corepack enable

# Install only production deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

RUN pnpm install --frozen-lockfile --prod

# Copy built app from builder
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json

EXPOSE 3000
ENV APP_ENV=prod NODE_ENV=production

CMD ["pnpm", "start"]
