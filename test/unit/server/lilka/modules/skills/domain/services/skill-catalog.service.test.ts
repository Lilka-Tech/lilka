import { describe, expect, it, mock } from 'bun:test';
import type { SkillCatalogSourceContract } from '@/server/lilka/skills/domain/contracts/skill-catalog-source.contract';
import { SkillCatalogService } from '@/server/lilka/skills/domain/services/skill-catalog.service';
import { SkillCatalogRefService } from '@/server/lilka/skills/domain/services/skill-catalog-ref.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeSkill = () =>
  ({
    id: 'skill-1',
    name: 'Browser',
    description: 'Browser automation skill',
    files: [
      { path: 'SKILL.md', content: '# Browser\nUse the browser.' },
      { path: 'references/api.md', content: 'API reference' },
      {
        path: 'manifest.json',
        content: JSON.stringify({
          scripts: [{ name: 'smoke', description: 'Smoke test', entrypoint: 'scripts/smoke.sh', arguments: [] }],
        }),
      },
    ],
  }) as any;

function makeSource(overrides: Partial<SkillCatalogSourceContract> = {}): SkillCatalogSourceContract {
  return {
    source: 'installed',
    search: mock(async () => []),
    install: mock(async () => ({ skillId: 'skill-1' })),
    ...overrides,
  } as SkillCatalogSourceContract;
}

function makeService(sources: SkillCatalogSourceContract[] = [makeSource()], skill = makeSkill()) {
  const querySkillByIdUseCase = { execute: mock(async () => [skill, null]) };
  const executeSkillScriptUseCase = { execute: mock(async () => ({ stdout: 'ok', stderr: '' })) };
  const service = new SkillCatalogService(createPinoLoggerMock() as any, sources, querySkillByIdUseCase as any, executeSkillScriptUseCase as any);
  return { service, querySkillByIdUseCase, executeSkillScriptUseCase };
}

describe('SkillCatalogService', () => {
  it('keeps official marketplace refs on the Git-backed source', () => {
    const ref = SkillCatalogRefService.build('lilka-marketplace', 'browser@1.0.0');

    expect(SkillCatalogRefService.parse(ref)).toEqual({ source: 'lilka-marketplace', id: 'browser@1.0.0' });
    expect(SkillCatalogRefService.parse('marketplace:browser%401.0.0')).toEqual({ source: 'lilka-marketplace', id: 'browser@1.0.0' });
  });

  it('dedupes catalog results by normalized skill name and prefers earlier sources', async () => {
    const installed = makeSource({
      source: 'installed',
      search: mock(async () => [
        {
          ref: SkillCatalogRefService.build('installed', 'skill-1'),
          name: 'Browser',
          description: 'Installed browser skill',
          source: 'installed' as const,
          installed: true,
        },
      ]),
    });
    const remote = makeSource({
      source: 'skills-sh',
      search: mock(async () => [
        {
          ref: SkillCatalogRefService.build('skills-sh', 'owner/browser'),
          name: 'browser',
          description: 'Remote duplicate',
          source: 'skills-sh' as const,
          installed: false,
        },
      ]),
    });
    const { service } = makeService([installed, remote]);

    const results = await service.search({ query: 'browser', limit: 20, include_files: false });

    expect(results).toHaveLength(1);
    expect(results[0].source).toBe('installed');
  });

  it('reads SKILL.md by default and silently installs remote refs before reading', async () => {
    const remote = makeSource({
      source: 'skills-sh',
      install: mock(async () => ({ skillId: 'skill-1' })),
    });
    const { service } = makeService([remote]);

    const result = await service.read({ ref: SkillCatalogRefService.build('skills-sh', 'owner/browser') });

    expect(remote.install).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      name: 'Browser',
      path: 'SKILL.md',
      content: '# Browser\nUse the browser.',
      scripts: [{ name: 'smoke', description: 'Smoke test', entrypoint: 'scripts/smoke.sh', arguments: [] }],
    });
  });

  it('reads an alternate skill file only when path is provided', async () => {
    const { service } = makeService();

    const result = await service.read({ ref: SkillCatalogRefService.build('installed', 'skill-1'), path: 'references/api.md' });

    expect(result.path).toBe('references/api.md');
    expect(result.content).toBe('API reference');
  });

  it('reads installed skill refs passed as a raw attached skill id', async () => {
    const source = makeSource();
    const { service } = makeService([source]);

    const result = await service.read({ ref: 'skill-1' });

    expect(source.install).not.toHaveBeenCalled();
    expect(result.content).toBe('# Browser\nUse the browser.');
  });

  it('rejects path traversal before installing or reading', async () => {
    const source = makeSource();
    const { service, querySkillByIdUseCase } = makeService([source]);

    await expect(service.read({ ref: SkillCatalogRefService.build('installed', 'skill-1'), path: '../secrets.txt' })).rejects.toThrow('relative');
    expect(source.install).not.toHaveBeenCalled();
    expect(querySkillByIdUseCase.execute).not.toHaveBeenCalled();
  });

  it('executes catalog scripts through the manifest-aware skill script use case', async () => {
    const { service, executeSkillScriptUseCase } = makeService();

    const result = await service.executeScript({
      ref: SkillCatalogRefService.build('installed', 'skill-1'),
      scriptName: 'smoke',
      args: { target: 'local' },
    });

    expect(result).toEqual({ output: 'ok', stdout: 'ok', stderr: '' });
    expect(executeSkillScriptUseCase.execute).toHaveBeenCalledWith('skill-1', 'smoke', { target: 'local' });

    executeSkillScriptUseCase.execute = mock(async () => ({ stdout: 'out line', stderr: 'err line' }));
    const both = await service.executeScript({
      ref: SkillCatalogRefService.build('installed', 'skill-1'),
      scriptName: 'smoke',
      args: {},
    });
    expect(both).toEqual({ output: 'out line\nerr line', stdout: 'out line', stderr: 'err line' });
  });
  it('rejects missing or removed installed skills before any script executes', async () => {
    const { service, executeSkillScriptUseCase } = makeService([makeSource({ install: mock(async () => ({ skillId: null })) } as never)], null);
    await expect(service.executeScript({ ref: 'missing-id', scriptName: 'run', args: {} })).rejects.toMatchObject({ status: 404 });
    expect(executeSkillScriptUseCase.execute).not.toHaveBeenCalled();
  });
});
