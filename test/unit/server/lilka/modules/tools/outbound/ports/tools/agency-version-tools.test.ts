import { describe, expect, it, mock } from 'bun:test';
import { AgencyVersionTools } from '@/server/lilka/tools/outbound/tools/lilka/agency-version.tools';

const agencyId = 'c9724581-7127-4b44-8f88-b1c695587adc';
const versionId = 'c9724581-7127-4b44-8f88-b1c695587add';
function setup(projectId = 'active', versionAgencyId = agencyId) {
  const definitions = new Map<string, any>();
  const versions = {
    findVersionsByAgency: mock(async () => [{ id: versionId, agencyId, version: 1, isCurrent: true, snapshotJson: { secret: 'large snapshot' } }]),
    findVersionById: mock(async () => ({ id: versionId, agencyId: versionAgencyId })),
    markVersionAsCurrent: mock(async () => ({})),
    saveAsNewVersion: mock(async () => ({})),
  };
  new AgencyVersionTools(
    { register: (name: string, definition: any) => definitions.set(name, definition) } as any,
    { execute: async () => ({ id: agencyId, projectId }) } as any,
    versions as any,
  ).registerAll();
  return { definitions, versions };
}
describe('Agency version workspace scope', () => {
  it('blocks missing project and foreign agency before repository access', async () => {
    const { definitions, versions } = setup('foreign');
    await expect(definitions.get('save_agency_version').execute({ agencyId })).rejects.toThrow('active project');
    await expect(definitions.get('save_agency_version').execute({ agencyId, __activeProjectId: 'active' })).rejects.toThrow('does not belong');
    expect(versions.saveAsNewVersion).not.toHaveBeenCalled();
  });
  it('blocks a version of another agency before applying it', async () => {
    const { definitions, versions } = setup('active', 'foreign');
    await expect(definitions.get('set_current_agency_version').execute({ agencyId, versionId, __activeProjectId: 'active' })).rejects.toThrow(
      'Version does not belong',
    );
    expect(versions.markVersionAsCurrent).not.toHaveBeenCalled();
  });
  it('lists metadata without expanding snapshots into context', async () => {
    const { definitions } = setup();
    expect(await definitions.get('list_agency_versions').execute({ agencyId, __activeProjectId: 'active' })).toEqual([
      { id: versionId, agencyId, version: 1, isCurrent: true },
    ]);
  });
});
