import { expect, it } from 'bun:test';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';

const requirement = {
  projectId: 'project-a',
  requirementRef: 'plugin:qa',
  format: 'codex',
  version: '1.0.0',
  digest: 'a'.repeat(64),
  source: { type: 'local-import' },
  componentRefs: ['skill:qa'],
  bindings: [{ agentRef: 'agent:qa', componentRef: 'skill:qa' }],
  status: 'unresolved',
  resolvedPluginId: null,
  message: 'Private local diagnostic',
};
function fixture(installed = false) {
  const queries: unknown[] = [];
  const service = new NativePluginService(
    {
      find: async () => (installed ? [{ id: 'plugin-id', namespace: 'qa', format: 'codex', status: 'installed', activeVersionId: 'version-id' }] : []),
    } as never,
    { findOne: async () => ({ id: 'version-id', version: '2.0.0', digest: 'b'.repeat(64), provenance: 'local-import' }) } as never,
    { find: async () => [] } as never,
    { find: async () => [] } as never,
    {} as never,
    {
      find: async (query: any) => {
        queries.push(query);
        return query.where.projectId === requirement.projectId ? [requirement] : [];
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, queries };
}

it('retains unresolved portable requirements without exposing local resolution state or dropping bindings', async () => {
  const { service, queries } = fixture();
  const output = await service.portableRequirements('project-a', new Map());
  expect(output).toEqual([
    {
      ref: requirement.requirementRef,
      format: 'codex',
      version: '1.0.0',
      digest: requirement.digest,
      source: requirement.source,
      componentRefs: requirement.componentRefs,
      bindings: requirement.bindings,
      resolved: false,
    },
  ]);
  expect(queries).toEqual([{ where: { projectId: 'project-a' } }]);
  expect(JSON.stringify(output)).not.toContain('Private local diagnostic');
});

it('preserves the required immutable version when a different local version is installed', async () => {
  const { service } = fixture(true);
  const output = await service.portableRequirements('project-a', new Map());
  expect(output).toHaveLength(1);
  expect(output[0]).toMatchObject({ ref: 'plugin:qa', version: '1.0.0', digest: requirement.digest, resolved: false });
});

it('does not export another project requirements', async () => {
  const { service } = fixture();
  expect(await service.portableRequirements('project-b', new Map())).toEqual([]);
});
