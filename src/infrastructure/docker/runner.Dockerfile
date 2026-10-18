FROM oven/bun:1.4.2 AS build
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
    python3 make g++ libx11-dev libxtst-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile --production
COPY src ./src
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
    ./src/server/runner/main.ts

FROM oven/bun:1.4.2
RUN groupadd --system --gid 10001 lilka && useradd --system --uid 10001 --gid lilka --no-create-home lilka
WORKDIR /app
COPY --from=build --chown=lilka:lilka /app/dist ./dist
COPY --from=build --chown=lilka:lilka /app/node_modules ./node_modules
USER lilka
ENV RUNNER_PORT=3002 NODE_ENV=PRD CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false
EXPOSE 3002
CMD ["bun", "--no-install", "dist/main.js"]
