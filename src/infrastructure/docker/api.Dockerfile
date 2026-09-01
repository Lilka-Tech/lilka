FROM oven/bun:1.4.0 AS build
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
    python3 make g++ libx11-dev libxtst-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock tsconfig.json ./
RUN bun install --frozen-lockfile --production
COPY src ./src
RUN bun build --target=bun --outdir=./dist \
    --external sqlite3 \
    --external @nestjs/websockets \
    --external @nestjs/microservices \
    --external @fastify/view \
    ./src/server/api/main.ts \
    ./src/server/api/migrate.ts

FROM oven/bun:1.4.0
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
ENV PORT=3001 NODE_ENV=PRD
EXPOSE 3001
CMD ["bun", "run", "dist/main.js"]
