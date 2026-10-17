import { describe, expect, it, mock } from 'bun:test';
import { AGENCY_WORKSPACE_TOOL_NAMES, AgencyTools } from '@/server/lilka/tools/outbound/tools/lilka/agency.tools';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';

function fixture() {
  const tools = new Map<string, any>();
  const agency = {
    id: 'agency-1',
    name: 'Workflow',
    description: 'Test',
    projectId: 'project-1',
    entryStepId: 'step-1',
    steps: [{ id: 'step-1', agent: { acpEnv: { TOKEN: 'secret' } }, executionContext: { requestMetadata: { token: 'secret' } } }],
  };
  const query = { execute: mock(async () => agency) };
  const create = { execute: mock(async (data: any) => ({ ...agency, ...data })) };
  const update = { execute: mock(async (_id: string, data: any) => ({ ...agency, ...data })) };
  new AgencyTools(
    { register: (name: string, definition: any) => tools.set(name, definition) } as any,
    { execute: async () => [agency] } as any,
    query as any,
    create as any,
    update as any,
    { execute: async () => undefined } as any,
    { mapAgencySummary: (value: any) => value } as any,
  ).registerAll();
  return { tools, agency, query, create, update };
}

describe('AgencyTools configuration parity', () => {
  it('registers every declared operation and reads entry and steps for verification', async () => {
    const { tools, agency, query } = fixture();
    expect([...tools.keys()]).toEqual([...AGENCY_WORKSPACE_TOOL_NAMES]);
    const result = await tools.get('get_agency').execute({ __activeProjectId: 'project-1', id: agency.id });
    expect(query.execute).toHaveBeenCalledWith(agency.id);
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(result).toMatchObject({ entryStepId: 'step-1', steps: [{ id: 'step-1' }] });
    await expect(tools.get('get_agency').execute({ id: agency.id, __activeProjectId: 'foreign' })).rejects.toThrow('active project');
  });

  it('preserves server project context when creating an agency', async () => {
    const { tools, create } = fixture();
    await tools.get('create_agency').execute({ name: 'Test', description: 'Goal', __activeProjectId: 'project-1' });
    expect(create.execute).toHaveBeenCalledWith({
      name: 'Test',
      description: 'Goal',
      projectId: 'project-1',
      outputPath: './output',
      outputFormat: OutputFormat.MD,
    });
    expect(tools.get('create_agency').parametersSchema.properties.projectId).toBeUndefined();
    await expect(tools.get('create_agency').execute({ name: 'Test', description: 'Goal', projectId: 'forged' })).rejects.toThrow('active project');
  });

  it('delegates entry validation to the domain and permits clearing the entry', async () => {
    const { tools, update } = fixture();
    await tools
      .get('update_agency')
      .execute({ __activeProjectId: 'project-1', id: 'agency-1', entryStepId: 'step-2', outputPath: './artifacts', outputFormat: OutputFormat.JSON });
    expect(update.execute).toHaveBeenLastCalledWith(
      'agency-1',
      expect.objectContaining({ entryStepId: 'step-2', outputPath: './artifacts', outputFormat: 'json' }),
    );
    await tools.get('update_agency').execute({ __activeProjectId: 'project-1', id: 'agency-1', entryStepId: null });
    expect(update.execute).toHaveBeenLastCalledWith('agency-1', expect.objectContaining({ entryStepId: null }));
    update.execute.mockRejectedValueOnce(new Error('Invalid entry step'));
    await expect(tools.get('update_agency').execute({ __activeProjectId: 'project-1', id: 'agency-1', entryStepId: 'foreign' })).rejects.toThrow(
      'Invalid entry step',
    );
  });
});
