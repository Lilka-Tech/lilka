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
    ./src/server/api/main.ts \
    ./src/server/api/migrate.ts

FROM oven/bun:1.4.2
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
ENV PORT=3001 NODE_ENV=PRD
EXPOSE 3001
CMD ["bun", "--no-install", "dist/main.js"]
