FROM oven/bun:1.4.2 AS ui
WORKDIR /app/ui
COPY src/server/apps/coding-agents/ui/package.json src/server/apps/coding-agents/ui/bun.lock ./
RUN bun install --frozen-lockfile
COPY src/server/apps/coding-agents/ui ./
RUN bun run build

FROM oven/bun:1.4.2 AS build
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
    python3 make g++ libx11-dev libxtst-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile --production
COPY src ./src
COPY --from=ui /app/ui/dist ./src/server/apps/coding-agents/ui/dist
RUN bun build --target=bun --define 'process.env.NODE_ENV=globalThis.process.env.NODE_ENV' --outdir=./dist \
    --external sqlite3 \
    --external pino \
    --external thread-stream \
    --external pino-pretty \
    --external bullmq \
    --external ioredis \
    --external app-root-path \
    --external msgpackr \
    --external msgpackr-extract \
    --external bindings \
    --external @nestjs/websockets \
    --external @nestjs/microservices \
    --external @fastify/view \
    --external @nestjs/platform-express \
    --external class-transformer \
    --external class-validator \
    ./src/server/apps/coding-agents/main.ts \
    ./src/server/apps/coding-agents/migrate.ts \
    ./src/server/apps/coding-agents/worker.ts

FROM oven/bun:1.4.2
RUN groupadd --system --gid 10001 lilka && useradd --system --uid 10001 --gid lilka --no-create-home lilka
WORKDIR /app
COPY --from=build --chown=lilka:lilka /app/dist ./dist
COPY --from=build --chown=lilka:lilka /app/node_modules ./node_modules
COPY --from=build --chown=lilka:lilka /app/src/server/apps/coding-agents/ui/dist ./src/server/apps/coding-agents/ui/dist
USER lilka
ENV CODING_AGENTS_PORT=3003 NODE_ENV=PRD
EXPOSE 3003
CMD ["bun", "--no-install", "dist/main.js"]
