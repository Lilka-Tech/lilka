// Self-contained in-memory NestApp bootstrap for the performance macrobenchmarks.
//
// WHY THIS EXISTS (and does not reuse test/e2e/lilka/setup.ts directly):
// The shared e2e `createE2EApp` passes `entities: ['src/**/*.entity{.ts,.js}']`
// to TypeORM. That glob drives TypeORM's DirectoryExportedClassesLoader →
// glob → minimatch@9 → `require('brace-expansion').default(...)`. The project's
// `overrides` pin brace-expansion@5, which is ESM-first and exports only a
// NAMED `expand` (no `default`), so under Bun `.default` is undefined and the
// call throws `is not a function`. This breaks *every* app-booting e2e test in
// the repo right now — not just this harness.
//
// FIX SCOPED TO THE HARNESS (no src / package.json / shared-setup changes):
// Every domain module already registers its entities via
// `TypeOrmModule.forFeature([...])` (41 modules), and `autoLoadEntities: true`
// picks those up. So the `entities` glob is redundant — dropping it means the
// glob/minimatch path is never invoked, while the wired app is otherwise
// identical to the e2e one. We reuse `e2eModules` from the shared setup for the
// module list, but build the TypeORM root here without the glob.

import { Injectable } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DesktopHealthController } from '@/server/lilka/desktop-health.controller';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

type MacroAppOptions = {
  runToolBootstrap?: boolean;
};

/**
 * Boot the in-memory Nest application with the given modules. Mirrors the shared
 * e2e app but registers entities via `autoLoadEntities` only (no glob), so it is
 * immune to the brace-expansion/minimatch resolution bug. Returns the same shape
 * as `createE2EApp`.
 */
export async function createMacroApp(modules: any[] = [], options: MacroAppOptions = {}) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        // Intentionally NO `entities: [glob]`. autoLoadEntities collects every
        // entity registered through the domain modules' forFeature() calls.
        synchronize: true,
        autoLoadEntities: true,
      }),
      TRPCModule.forRoot({}),
      GlobalModule,
      ProjectsModule,
      LoggerModule.forRoot({
        pinoHttp: { transport: { target: 'pino-pretty', options: { singleLine: true } } },
      }),
      ...modules,
    ],
    // Mount the real desktop health route so HTTP/load benches hit a genuine
    // Partial benchmark health explicitly supplies its readiness dependencies.
    // It is not a measurement of packaged/deferred product bootstrap.
    controllers: [DesktopHealthController],
    providers: [
      DatabaseReadinessService,
      {
        provide: LocalBootstrapState,
        useFactory: () => {
          const state = new LocalBootstrapState();
          state.markComplete();
          return state;
        },
      },
    ],
  });

  // Silence heavy bootstrap seeders unless a suite explicitly needs them.
  try {
    builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  } catch {}
  if (!options.runToolBootstrap) {
    try {
      builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
    } catch {}
    try {
      builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
    } catch {}
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  try {
    await app.init();
    // Fastify needs an explicit host to bind the ephemeral port; getHttpServer()
    // exposes the underlying node server once listening.
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;
    return { app, baseUrl, moduleRef };
  } catch (error) {
    await app.close();
    throw error;
  }
}
