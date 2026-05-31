module.exports = {
  ignores: [
    // Bun runtime/test specifier; provided by Bun, not package.json.
    'bun:test',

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
  ],
};
