import { describe, expect, it } from 'bun:test';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';

const entity = {
  id: 'owned-tool',
  kind: 'custom',
  status: 'ready',
  projectId: 'project-a',
  ref: 'owned-ref',
  runtimeName: 'owned_runtime',
  name: 'Owned tool',
  description: 'Approved operation',
  version: '1.0.0',
  digest: 'owned-digest',
  executor: { type: 'script', runtime: 'python', entrypoint: 'main.py', files: { 'main.py': 'print("{}")' } },
  parametersSchema: { type: 'object', properties: { marker: { type: 'string' } } },
} as any;
function fixture() {
  const state = { approval: null as any, secrets: [] as any[], binding: null as any, mcp: null as any, queries: [] as any[] };
  const runtime = new CustomToolRuntimeService(
    {} as any,
    {} as any,
    { find: async () => state.secrets } as any,
    { findOneBy: async () => state.binding } as any,
    { findOneBy: async () => state.mcp } as any,
    {} as any,
    {} as any,
    {} as any,
    {
      findOneBy: async (where: any) => {
        state.queries.push(where);
        return state.approval;
      },
    } as any,
  );
  return { runtime, state };
}
describe('custom tool eligibility before provider advertisement', () => {
  it('omits a ready legacy row without approval for the exact revision', async () => {
    const { runtime, state } = fixture();
    expect(await runtime.definition(entity, 'project-a')).toBeNull();
    expect(state.queries).toEqual([{ projectId: 'project-a', toolRef: 'owned-ref', version: '1.0.0', digest: 'owned-digest' }]);
    state.approval = { id: 'approved' };
    const definition = await runtime.definition(entity, 'project-a');
    expect(definition?.name).toBe('owned_runtime');
    expect(definition?.parametersSchema).toEqual(entity.parametersSchema);
    expect(await runtime.definition(entity, 'project-b')).toBeNull();
  });
  it('requires every declared secret without exposing stored values', async () => {
    const { runtime, state } = fixture();
    state.approval = {};
    const secretTool = { ...entity, permissionManifest: { secrets: ['QA_REQUIRED'] } };
    expect(await runtime.definition(secretTool, 'project-a')).toBeNull();
    state.secrets = [{ name: 'QA_OTHER', encryptedValue: 'private-fixture' }];
    expect(await runtime.definition(secretTool, 'project-a')).toBeNull();
    state.secrets = [{ name: 'QA_REQUIRED', encryptedValue: 'private-fixture' }];
    const definition = await runtime.definition(secretTool, 'project-a');
    expect(definition?.name).toBe(entity.runtimeName);
    expect(JSON.stringify(definition)).not.toContain('private-fixture');
  });
  it('omits an MCP tool with missing binding or deleted server', async () => {
    const { runtime, state } = fixture();
    state.approval = {};
    const mcpTool = { ...entity, executor: { type: 'mcp', serverRequirementRef: 'owned-server', remoteToolName: 'echo' } };
    expect(await runtime.definition(mcpTool, 'project-a')).toBeNull();
    state.binding = { mcpId: 'owned-mcp' };
    expect(await runtime.definition(mcpTool, 'project-a')).toBeNull();
    state.mcp = { id: 'owned-mcp' };
    expect((await runtime.definition(mcpTool, 'project-a'))?.name).toBe(entity.runtimeName);
  });
});

it('reports safe revision diagnostics without foreign identities or private configuration', async () => {
  const { runtime, state } = fixture();
  const reports: any[] = [];
  const report = (value: any) => reports.push(value);
  expect(await runtime.definition(entity, 'project-a', undefined, report)).toBeNull();
  expect(reports[0]).toMatchObject({
    available: false,
    ref: 'owned-ref',
    version: '1.0.0',
    digest: 'owned-digest',
    status: 'review-required',
    reasonCode: 'CUSTOM_TOOL_APPROVAL_REQUIRED',
  });
  state.approval = { permissions: 'private-approval' };
  expect(await runtime.definition(entity, 'project-a', undefined, report)).not.toBeNull();
  expect(reports[1]).toMatchObject({ available: true, reasonCode: 'CUSTOM_TOOL_READY' });
  await runtime.definition({ ...entity, ref: 'foreign-private-ref', digest: 'foreign-private-digest' }, 'project-b', undefined, report);
  expect(reports[2]).toMatchObject({ available: false, reasonCode: 'CUSTOM_TOOL_PROJECT_SCOPE_MISMATCH' });
  expect(JSON.stringify(reports)).not.toContain('foreign-private');
  expect(JSON.stringify(reports)).not.toContain('private-approval');
  expect(JSON.stringify(reports)).not.toContain('main.py');
});
