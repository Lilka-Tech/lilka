import { expect, it } from 'bun:test';
import { MODULE_METADATA, SELF_DECLARED_DEPS_METADATA } from '@nestjs/common/constants';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';

it('provides every explicit TypeORM repository used by snapshot import and export in ProjectsModule', () => {
  const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, ProjectsModule) as Array<{ providers?: Array<{ provide?: unknown }> }>;
  const tokens = new Set(imports.flatMap((module) => (module.providers ?? []).map((provider) => provider.provide)));
  for (const useCase of [ApplyProjectSnapshotUseCase, BuildProjectSnapshotUseCase]) {
    const dependencies = Reflect.getMetadata(SELF_DECLARED_DEPS_METADATA, useCase) as Array<{ param: unknown }>;
    const repositories = dependencies.filter((dependency) => typeof dependency.param === 'string' && dependency.param.endsWith('Repository'));
    expect(repositories.length).toBeGreaterThan(0);
    for (const dependency of repositories) expect(tokens.has(dependency.param), `${useCase.name} requires ${String(dependency.param)}`).toBe(true);
  }
});
