/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'domain-no-inbound',
      severity: 'error',
      comment: 'Domain must not import from inbound/.',
      from: { path: '^src/server/[^/]+/[^/]+/domain/' },
      to: { path: '^src/server/[^/]+/[^/]+/inbound/' },
    },
    {
      name: 'domain-no-outbound',
      severity: 'error',
      comment: 'Domain must not import from outbound/.',
      from: {
        path: '^src/server/[^/]+/[^/]+/domain/',
        pathNot: '^src/server/lilka/memory-strategies/domain/',
      },
      to: { path: '^src/server/[^/]+/[^/]+/outbound/' },
    },
    {
      name: 'no-cross-module-domain',
      severity: 'error',
      comment:
        'Domain of module A must not import module B. Use contract + adapter. ' +
        'Exception: entity→entity via @ManyToOne/@ManyToMany (TypeORM FKs represent data modeling, not behavioral coupling).',
      from: {
        path: '^src/server/([^/]+)/([^/]+)/domain/',
        pathNot: '^src/server/[^/]+/[^/]+/domain/entities/|^src/server/lilka/memory-strategies/domain/|^src/server/lilka/memories/domain/',
      },
      to: {
        path: '^src/server/$1/(?!$2)(?!shared)([^/]+)/',
        pathNot: '^src/server/[^/]+/[^/]+/domain/entities/',
      },
    },
    {
      name: 'shared-no-module-deps',
      severity: 'error',
      comment: 'src/server/shared must not depend on any domain module.',
      from: { path: '^src/server/shared/' },
      to: {
        path: '^src/server/(?!shared)[^/]+/[^/]+/',
      },
    },
    {
      name: 'atoms-no-feature',
      severity: 'error',
      comment: 'Shared atoms/molecules/ui cannot import feature code.',
      from: { path: '^src/client/[^/]+/components/(atoms|molecules|ui)/' },
      to: { path: '^src/client/[^/]+/features/' },
    },
    {
      name: 'no-mapper-in-domain',
      severity: 'error',
      comment: 'Mappers belong in outbound/ only.',
      from: { path: '^src/server/[^/]+/[^/]+/domain/.+\\.mapper\\.ts$' },
      to: { path: '.+' },
    },
    {
      name: 'no-formatter-in-domain',
      severity: 'error',
      comment: 'Formatters belong in inbound/ only.',
      from: { path: '^src/server/[^/]+/[^/]+/domain/.+\\.formatter\\.ts$' },
      to: { path: '.+' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Entity↔entity cycles are allowed for TypeORM bidirectional relations; other cycles remain forbidden.',
      from: { pathNot: '^src/server/[^/]+/[^/]+/domain/entities/' },
      to: { circular: true },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: ['src/client/lilka/trpc/', 'dist/', 'node_modules/'],
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
};
