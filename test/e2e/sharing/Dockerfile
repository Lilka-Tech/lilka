FROM rust:1.98.1-bookworm AS native
WORKDIR /native
COPY src/infrastructure/native/harness-fs/ .
RUN cargo build --locked --release

FROM oven/bun:1.4.2 AS runtime
USER root
RUN apt-get update && apt-get install -y --no-install-recommends git python3 make g++ ca-certificates curl libxtst-dev libpng-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY src/infrastructure/repo ./src/infrastructure/repo
COPY src/assets ./src/assets
COPY test/e2e/sharing ./test/e2e/sharing
COPY --from=native /native/target/release/liblilka_harness_fs.so ./output/native/harness-fs/harness-fs.node
COPY --from=native /native/target/release/memory-sandbox ./output/native/harness-fs/memory-sandbox
ENV HOME=/home/lilka LILKA_DATA_DIR=/home/lilka/.lilka LILKA_DATABASE_PATH=/home/lilka/.lilka/lilka.db LILKA_COMPACT_LOGS=true PORT=3000
RUN mkdir -p /home/lilka/.lilka
CMD ["bun", "src/server/lilka/main.ts"]
