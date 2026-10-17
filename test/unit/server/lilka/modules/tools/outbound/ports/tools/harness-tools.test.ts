import { describe, expect, it, mock } from 'bun:test';
import { HarnessTools } from '@/server/lilka/tools/outbound/tools/lilka/harness.tools';

const projectId = 'c9724581-7127-4b44-8f88-b1c695587adc';
function setup() {
  const definitions = new Map<string, any>();
  const harness = {
    status: mock(async (id: string) => ({ projectId: id })),
    reconcile: mock(async () => ({})),
    setSharing: mock(async () => ({})),
    setHarnessRepository: mock(async () => ({})),
    decideTrust: mock(async () => ({})),
  };
  new HarnessTools({ register: (name: string, definition: any) => definitions.set(name, definition) } as any, harness as any).registerAll();
  return { definitions, harness };
}
describe('Harness workspace tools', () => {
  it('requires server-injected scope and ignores a model projectId', async () => {
    const { definitions, harness } = setup();
    await expect(definitions.get('get_harness_status').execute({ projectId })).rejects.toThrow('active project');
    await definitions.get('get_harness_status').execute({ __activeProjectId: projectId, projectId: 'foreign' });
    expect(harness.status).toHaveBeenCalledWith(projectId);
  });
  it('validates sharing input before calling native service', async () => {
    const { definitions, harness } = setup();
    await expect(definitions.get('set_harness_sharing').execute({ __activeProjectId: projectId, enabled: 'true' })).rejects.toThrow();
    expect(harness.setSharing).not.toHaveBeenCalled();
    await definitions.get('set_harness_sharing').execute({ __activeProjectId: projectId, enabled: false });
    expect(harness.setSharing).toHaveBeenCalledWith({ projectId, enabled: false });
  });
  it('does not forward model-supplied actor identity or repository clone URL', async () => {
    const { definitions, harness } = setup();
    await definitions
      .get('set_harness_repository')
      .execute({ __activeProjectId: projectId, repositoryPath: null, cloneUrl: 'https://example.com/unrequested.git' });
    expect(harness.setHarnessRepository).toHaveBeenCalledWith({ projectId, repositoryPath: null });
    await definitions
      .get('decide_harness_trust')
      .execute({ __activeProjectId: projectId, path: 'agents/a.md', digest: 'a'.repeat(64), decision: 'rejected', userId: 'spoofed' });
    expect(harness.decideTrust).toHaveBeenCalledWith(projectId, { path: 'agents/a.md', digest: 'a'.repeat(64), decision: 'rejected' });
  });
});
