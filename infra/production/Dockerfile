FROM node:24-slim AS build
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @workmesh/contracts build \
  && pnpm --filter @workmesh/api build \
  && WORKMESH_API_URL=http://api:4200 NEXT_TELEMETRY_DISABLED=1 pnpm --filter @workmesh/web build
RUN pnpm --filter @workmesh/api deploy --prod --legacy /out/api \
  && pnpm --filter @workmesh/web deploy --prod --legacy /out/web \
  && cp -r apps/web/.next /out/web/ && rm -rf /out/web/.next/cache /out/web/.next/dev

# Runs once at each update, then stops.
FROM build AS migrate
WORKDIR /app/apps/api
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM node:24-slim AS api
# The watermark is drawn as text, so the server needs a font.
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/* \
  && mkdir /data && chown node:node /data
WORKDIR /app
COPY --from=build /out/api ./
USER node
ENV NODE_ENV=production HOST=0.0.0.0 TRUST_PROXY=uniquelocal UPLOAD_DIR=/data
EXPOSE 4200
HEALTHCHECK --interval=15s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:4200/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]

FROM node:24-slim AS web
WORKDIR /app
COPY --from=build /out/web ./
USER node
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
EXPOSE 3200
HEALTHCHECK --interval=15s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:3200/sign-in').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3200"]
