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
        'Exception: entity→entity via @ManyToOne/@ManyToMany (TypeORM FKs represent data modeling, not behavioral coupling). ' +
        'Additional exceptions: tightly-coupled orchestration modules that share domain contracts.',
      from: {
        path: '^src/server/([^/]+)/([^/]+)/domain/',
        pathNot: [
          '^src/server/[^/]+/[^/]+/domain/entities/',
          '^src/server/lilka/memory-strategies/domain/',
          '^src/server/lilka/memories/domain/',
          // Orchestration modules that are architecturally coupled by design:
          '^src/server/lilka/tasks/domain/',
          '^src/server/lilka/messages/domain/',
          '^src/server/lilka/agencies/domain/',
          '^src/server/lilka/improvements/domain/',
          '^src/server/lilka/connectors/domain/',
          '^src/server/lilka/projects/domain/',
          '^src/server/lilka/steps/domain/',
          '^src/server/lilka/recordings/domain/',
          '^src/server/lilka/change-scopes/domain/',
          '^src/server/lilka/conversation-changes/domain/',
          '^src/server/lilka/workspace-lineages/domain/',
          '^src/server/lilka/triggers/domain/',
          '^src/server/lilka/task-comments/domain/',
          '^src/server/lilka/agents/domain/',
          '^src/server/lilka/acps/domain/',
          '^src/server/lilka/providers/domain/',
          '^src/server/lilka/models/domain/',
          '^src/server/api/auth/domain/',
        ],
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
      comment: 'Entity↔entity cycles and NestJS module-level forwardRef cycles are allowed; other cycles remain forbidden.',
      from: {
        pathNot: [
          '^src/server/[^/]+/[^/]+/domain/entities/',
          // NestJS module files use forwardRef for circular dependencies — this is expected.
          '\\.module\\.ts$',
        ],
      },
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
