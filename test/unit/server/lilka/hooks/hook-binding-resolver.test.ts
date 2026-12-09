import { expect, test } from 'bun:test';
import { type HookBindingDocument, type HookBundleRef, resolveHookBindings } from '@/server/lilka/hooks/application/planning/hook-binding-resolver';

function bundle(name: string, version?: string): HookBundleRef {
  return version === undefined ? { name } : { name, version };
}

test('no bindings resolve to an empty compose plan', () => {
  expect(resolveHookBindings({ document: {}, agent: 'reviewer' })).toEqual({ bundles: [], resolution: 'compose', inheritedFromProject: [] });
});

test('project scope is the base layer', () => {
  const composed = resolveHookBindings({ document: { project: { bundles: [bundle('base'), bundle('base')], resolution: 'compose' } }, agent: 'reviewer' });
  expect(composed).toEqual({ bundles: [bundle('base')], resolution: 'compose', inheritedFromProject: [bundle('base')] });

  const overridden = resolveHookBindings({ document: { project: { bundles: [bundle('base')], resolution: 'override' } }, agent: 'reviewer' });
  expect(overridden).toEqual({ bundles: [bundle('base')], resolution: 'override', inheritedFromProject: [bundle('base')] });
});

test('agent compose inherits project bundles before its own', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('base')], resolution: 'compose' },
    agents: { reviewer: { bundles: [bundle('review')], resolution: 'compose' } },
  };
  const result = resolveHookBindings({ document, agent: 'reviewer' });
  expect(result.bundles).toEqual([bundle('base'), bundle('review')]);
  expect(result.resolution).toBe('compose');
  expect(result.inheritedFromProject).toEqual([bundle('base')]);
});

test('agent override drops project bundles', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('base'), bundle('shared', '1')], resolution: 'compose' },
    agents: { reviewer: { bundles: [bundle('review'), bundle('shared', '2')], resolution: 'override' } },
  };
  const result = resolveHookBindings({ document, agent: 'reviewer' });
  expect(result.bundles).toEqual([bundle('review'), bundle('shared', '2')]);
  expect(result.resolution).toBe('override');
  expect(result.inheritedFromProject).toEqual([]);
});

test('subproject compose then agent compose stacks layers in order', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('base')], resolution: 'compose' },
    subprojects: { api: { bundles: [bundle('api')], resolution: 'compose' } },
    agents: { reviewer: { bundles: [bundle('review')], resolution: 'compose' } },
  };
  const result = resolveHookBindings({ document, agent: 'reviewer', subproject: 'api' });
  expect(result.bundles).toEqual([bundle('base'), bundle('api'), bundle('review')]);
  expect(result.resolution).toBe('compose');
  expect(result.inheritedFromProject).toEqual([bundle('base')]);
});

test('subproject override replaces project bindings', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('base')], resolution: 'compose' },
    subprojects: { api: { bundles: [bundle('api')], resolution: 'override' } },
  };
  const alone = resolveHookBindings({ document, agent: 'missing', subproject: 'api' });
  expect(alone).toEqual({ bundles: [bundle('api')], resolution: 'override', inheritedFromProject: [] });

  document.agents = { reviewer: { bundles: [bundle('review')], resolution: 'compose' } };
  const layered = resolveHookBindings({ document, agent: 'reviewer', subproject: 'api' });
  expect(layered.bundles).toEqual([bundle('api'), bundle('review')]);
  expect(layered.resolution).toBe('compose');
  expect(layered.inheritedFromProject).toEqual([]);
});

test('dedupe across layers keeps the first occurrence', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('shared', '1'), bundle('base')], resolution: 'compose' },
    subprojects: { api: { bundles: [bundle('shared', '1'), bundle('api')], resolution: 'compose' } },
    agents: { reviewer: { bundles: [bundle('shared', '1'), bundle('shared', '2'), bundle('review')], resolution: 'compose' } },
  };
  const result = resolveHookBindings({ document, agent: 'reviewer', subproject: 'api' });
  expect(result.bundles).toEqual([bundle('shared', '1'), bundle('base'), bundle('api'), bundle('shared', '2'), bundle('review')]);
  expect(result.inheritedFromProject).toEqual([bundle('shared', '1'), bundle('base')]);
});

test('resolution is deterministic and preserves declaration order', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('zeta'), bundle('alpha', '2'), bundle('alpha', '1')], resolution: 'compose' },
    subprojects: { api: { bundles: [bundle('middle'), bundle('zeta')], resolution: 'compose' } },
    agents: { reviewer: { bundles: [bundle('outer'), bundle('alpha', '2')], resolution: 'compose' } },
  };
  const first = resolveHookBindings({ document, agent: 'reviewer', subproject: 'api' });
  const second = resolveHookBindings({ document, agent: 'reviewer', subproject: 'api' });
  expect(first).toEqual(second);
  expect(first.bundles.map((item) => `${item.name}@${item.version ?? 'latest'}`)).toEqual([
    'zeta@latest',
    'alpha@2',
    'alpha@1',
    'middle@latest',
    'outer@latest',
  ]);
});

test('unknown agent keeps project and subproject bindings only', () => {
  const document: HookBindingDocument = {
    project: { bundles: [bundle('base')], resolution: 'compose' },
    subprojects: { api: { bundles: [bundle('api')], resolution: 'compose' } },
    agents: { other: { bundles: [bundle('other')], resolution: 'override' } },
  };
  const result = resolveHookBindings({ document, agent: 'missing', subproject: 'api' });
  expect(result.bundles).toEqual([bundle('base'), bundle('api')]);
  expect(result.resolution).toBe('compose');
  expect(result.inheritedFromProject).toEqual([bundle('base')]);
});

test('empty bundle lists resolve cleanly', () => {
  const empty = resolveHookBindings({ document: { project: { bundles: [], resolution: 'compose' } }, agent: 'reviewer' });
  expect(empty).toEqual({ bundles: [], resolution: 'compose', inheritedFromProject: [] });

  const cleared = resolveHookBindings({
    document: {
      project: { bundles: [bundle('base')], resolution: 'compose' },
      agents: { reviewer: { bundles: [], resolution: 'override' } },
    },
    agent: 'reviewer',
  });
  expect(cleared).toEqual({ bundles: [], resolution: 'override', inheritedFromProject: [] });
});
