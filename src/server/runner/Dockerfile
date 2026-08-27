FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile --production
COPY src ./src
RUN bun build --target=bun --outdir=./dist \
    --external sqlite3 \
    --external @nestjs/websockets \
    --external @nestjs/microservices \
    --external @fastify/view \
    ./src/server/runner/main.ts

FROM oven/bun:1
RUN addgroup --system --gid 10001 lilka && adduser --system --uid 10001 --ingroup lilka lilka
WORKDIR /app
COPY --from=build --chown=lilka:lilka /app/dist ./dist
COPY --from=build --chown=lilka:lilka /app/node_modules ./node_modules
USER lilka
ENV RUNNER_PORT=3002 NODE_ENV=PRD CLOUD_MULTI_TENANT_EXECUTION_ENABLED=false
EXPOSE 3002
CMD ["bun", "run", "dist/main.js"]
