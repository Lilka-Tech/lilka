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
          // free-setup composes providers/oauth/acps into one onboarding wizard.
          '^src/server/lilka/free-setup/domain/',
          '^src/server/lilka/tasks/domain/',
          '^src/server/lilka/messages/domain/',
          '^src/server/lilka/conversations/domain/',
          '^src/server/lilka/terminal/domain/',
          '^src/server/lilka/agencies/domain/',
          '^src/server/lilka/improvements/domain/',
          '^src/server/lilka/connectors/domain/',
          '^src/server/lilka/projects/domain/',
          '^src/server/lilka/steps/domain/',
          '^src/server/lilka/recordings/domain/',
          '^src/server/lilka/worktrees/domain/',
          '^src/server/lilka/triggers/domain/',
          // Goals compose the conversation run loop, portable history files, projects and the
          // conversation-resume contract into one orchestration domain.
          '^src/server/lilka/goals/domain/',
          '^src/server/lilka/task-comments/domain/',
          '^src/server/lilka/agents/domain/',
          '^src/server/lilka/acps/domain/',
          '^src/server/lilka/providers/domain/',
          '^src/server/lilka/models/domain/',
          '^src/server/api/auth/domain/',
          // Managed appearances and skills clean up their marketplace installation row when the
          // owning artifact is removed. This one-way cleanup coupling to marketplace-catalog is
          // intentional and keeps shared/ free of module entities (see appearance-managed-mutations).
          '^src/server/lilka/icons/domain/',
          '^src/server/lilka/themes/domain/',
          '^src/server/lilka/skills/domain/',
          // Knowledge portable export/import shares harness filesystem + snapshot sanitization.
          '^src/server/lilka/knowledge-labs/domain/',
          // Secret vault services read the default user settings to scope stored credentials.
          '^src/server/lilka/secrets/domain/',
          // API app modules compose cloud, billing and project services in one deployable process.
          '^src/server/api/projects/domain/',
          // App registry composes billing entitlements into app activation decisions.
          '^src/server/api/app-registry/domain/',
          '^src/server/apps/coding-agents/cloud/domain/',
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
      // AgentMsg is the chat renderer composition root; it owns the A2UI surface mount point.
      from: { path: '^src/client/[^/]+/components/(atoms|molecules|ui)/', pathNot: 'AgentMsg.tsx$' },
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
      comment:
        'Entity↔entity cycles and NestJS module-level forwardRef cycles are allowed; other cycles remain forbidden. ' +
        'Cycles that only exist through dynamic import() (code-split lazy routes, e.g. routePrefetch) or through ' +
        'type-only imports are not real runtime cycles and are excluded.',
      from: {
        pathNot: [
          '^src/server/[^/]+/[^/]+/domain/entities/',
          // NestJS module files use forwardRef for circular dependencies — this is expected.
          '\\.module\\.ts$',
          // Generated i18n: codegen splits values (en.generated.ts) from the Message type (en.ts),
          // forming a type-only cycle with no runtime coupling.
          '^src/client/lilka/i18n/en\\.generated\\.ts$',
          '^src/client/lilka/i18n/en\\.ts$',
          // Lazy route-chunk registry: pages statically import it for hover-prefetch while it
          // dynamic-import()s the same pages for code-splitting. The cycle is broken at runtime by
          // the dynamic import and is the intended lazy-loading pattern.
          '^src/client/lilka/lib/routePrefetch\\.ts$',
          '^src/client/lilka/features/projects/ProjectWorkspaceLayout\\.tsx$',
          '^src/client/lilka/features/projects/ProjectsListLayout\\.tsx$',
          '^src/client/lilka/features/projects/ProjectsPage\\.tsx$',
          '^src/client/lilka/features/console/ConsolePage\\.tsx$',
        ],
      },
      to: {
        circular: true,
        // Match only cycles whose every edge exists at runtime during module loading.
        // This implements the documented type-only and lazy-import boundary above.
        viaOnly: { dependencyTypesNot: ['type-only', 'dynamic-import'] },
      },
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
