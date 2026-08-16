FROM node:22-alpine AS base
WORKDIR /app
# python3/make/g++ are required for node-gyp to build native addons
# (tree-sitter, msgpackr-extract) on alpine. node-gyp defaults to
# downloading Node headers from unofficial-builds.nodejs.org, which is
# slow/unreliable in CI and sandboxed networks; nodedir points it at the
# headers this image already ships under /usr/local/include/node instead.
RUN apk add --no-cache python3 make g++ && corepack enable
ENV npm_config_nodedir=/usr/local

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS dev
COPY . .
EXPOSE 8000
CMD ["pnpm", "dev"]

FROM deps AS build
COPY . .
RUN pnpm exec prisma generate
RUN pnpm build

FROM base AS prod
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/generated ./src/generated
COPY prisma ./prisma

EXPOSE 8000
CMD ["node", "dist/index.js"]
