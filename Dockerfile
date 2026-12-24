FROM node:24-alpine AS builder
WORKDIR /app

COPY package*.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN npm ci

COPY packages/shared/src ./packages/shared/src
COPY apps/api/src ./apps/api/src
COPY apps/api/migrations ./apps/api/migrations
COPY apps/web/index.html apps/web/vite.config.ts ./apps/web/
COPY apps/web/src ./apps/web/src
COPY data/seed ./data/seed

RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/migrations ./apps/api/migrations
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY --from=builder /app/data/seed ./data/seed

RUN npm ci --omit=dev --ignore-scripts

EXPOSE 4000
CMD ["node", "apps/api/dist/index.js"]
