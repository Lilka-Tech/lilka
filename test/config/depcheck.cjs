module.exports = {
  ignores: [
    // Bun runtime/test specifier; provided by Bun, not package.json.
    'bun:test',
    'bun',

    // TypeScript path aliases from tsconfig.json. Depcheck does not resolve them
    // in this Bun/NodeNext workspace and reports them as missing packages.
    '@/*',
    '@client/*',
    '@client-shared/*',
    '@server/*',

    // Runtime/config/tooling dependencies that are loaded by external tools,
    // package scripts, or configuration files rather than direct TS imports.
    'autoprefixer',
    'dependency-cruiser',
    'pino-pretty',
    'postcss',

    // typescript-language-server is used as a spawned binary for LSP integration,
    // not imported in source code. @types/pg provides types for TypeORM's pg driver.
    'typescript-language-server',
    '@types/pg',
  ],
};
