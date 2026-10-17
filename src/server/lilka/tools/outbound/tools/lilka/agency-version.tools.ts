import { Injectable } from '@nestjs/common';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { WORKSPACE_TOOL_GROUP } from '../../../domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '../../adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';

export const AGENCY_VERSION_WORKSPACE_TOOL_NAMES = ['list_agency_versions', 'get_agency_version', 'save_agency_version', 'set_current_agency_version'] as const;
type Scope = { agencyId: string; __activeProjectId?: string | null };

@Injectable()
export class AgencyVersionTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly agencies: QueryAgencyByIdUseCase,
    private readonly versions: AgencyVersionRepository,
  ) {}

  registerAll(): void {
    const agencyId = { type: 'string', description: 'Agency UUID in the active project.' };
    const versionId = { type: 'string', description: 'Version UUID belonging to that agency.' };
    registerTools(this.toolRegistry, [
      {
        name: 'list_agency_versions',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List saved versions of an active project agency, including current selection. Use get_agency_version to inspect the full snapshot before switching.',
        parametersSchema: { type: 'object', properties: { agencyId }, required: ['agencyId'] },
        execute: async (input: Scope) => {
          const id = await this.assertAgency(input);
          return (await this.versions.findVersionsByAgency(id)).map(({ id, agencyId, version, isCurrent }) => ({ id, agencyId, version, isCurrent }));
        },
      },
      {
        name: 'get_agency_version',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read the complete saved configuration snapshot for a version of an active project agency.',
        parametersSchema: { type: 'object', properties: { agencyId, versionId }, required: ['agencyId', 'versionId'] },
        execute: async (input: Scope & { versionId: string }) => {
          const id = await this.assertAgency(input);
          return this.assertVersion(id, input.versionId);
        },
      },
      {
        name: 'save_agency_version',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Save the current active project agency configuration as a new version using the native snapshot contract.',
        parametersSchema: { type: 'object', properties: { agencyId }, required: ['agencyId'] },
        execute: async (input: Scope) => this.versions.saveAsNewVersion(await this.assertAgency(input)),
      },
      {
        name: 'set_current_agency_version',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Select a saved version of an active project agency as current. Inspect its snapshot first. Applies the native version selection behavior.',
        parametersSchema: { type: 'object', properties: { agencyId, versionId }, required: ['agencyId', 'versionId'] },
        execute: async (input: Scope & { versionId: string }) => {
          const id = await this.assertAgency(input);
          const version = await this.assertVersion(id, input.versionId);
          return this.versions.markVersionAsCurrent(id, version.id);
        },
      },
    ]);
  }

  private async assertAgency(input: Scope): Promise<UUID> {
    if (!input.__activeProjectId) throw new Error('Agency version operations require an active project');
    const id = UuidSchema.parse(input.agencyId) as UUID;
    const agency = await this.agencies.execute(id);
    if (!agency || agency.projectId !== input.__activeProjectId) throw new Error('Agency does not belong to the active project');
    return id;
  }

  private async assertVersion(agencyId: UUID, versionId: string) {
    const version = await this.versions.findVersionById(UuidSchema.parse(versionId) as UUID);
    if (version.agencyId !== agencyId) throw new Error('Version does not belong to the requested agency');
    return version;
  }
}
