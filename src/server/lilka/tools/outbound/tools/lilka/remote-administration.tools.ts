import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '../../adapters/tool-registry.adapter';
import { CloudAdminSchema, ManagedSecretAdminSchema, WebhookAdminSchema } from '../../remote/remote-administration.schema';
import { RemoteAdministrationService } from '../../remote/remote-administration.service';
import { registerTools } from '../register-tool';
export const REMOTE_ADMINISTRATION_TOOL_NAMES = ['cloud_admin', 'webhook_admin', 'managed_secret_admin'] as const;
@Injectable()
export class RemoteAdministrationTools {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly administration: RemoteAdministrationService,
  ) {}
  registerAll() {
    const tools = [
      {
        name: 'cloud_admin',
        group: 'cloud' as const,
        schema: CloudAdminSchema,
        description:
          'Cloud worker secrets use the tenant cloud vault, distinct from managed project secrets. getSecretMaintenanceStatus returns tenant-scoped candidate counts, cleanup failure count and last check time only; listSecrets returns metadata; createSecret/rotateSecret resolve localSecretRef from the current principal/project vault and never return plaintext. Revision bindings map logical names to cloud secret metadata IDs. Writes require server role/scopes and Pro. Administer remote cloud deployments, revisions and runs using the authenticated platform session. Execution requires Plus or Pro; server roles and quotas apply. The remote project comes from the active local project binding. Supply a stable requestKey when creating a run; retry the same key after uncertain delivery. Deployment metadata is tenant-scoped. No token, tenant, user or remote project override is accepted.',
      },
      {
        name: 'webhook_admin',
        group: 'webhook' as const,
        schema: WebhookAdminSchema,
        description:
          'List, create, update, rotate, preview mapping, inspect deliveries or disable remote webhooks bound to the active project. Management and use require Pro; authorized reads and disable remain available after downgrade. Created/rotated signing credentials are stored in the local project vault and only credentialRef is returned. Preview validates mapping and does not send an external event. Never provide credentials in payloads.',
      },
      {
        name: 'managed_secret_admin',
        group: 'secret' as const,
        schema: ManagedSecretAdminSchema,
        description:
          'List, create, revoke and share managed project secrets using the authenticated remote project binding. Writes require Pro and server authorization; authorized metadata reads survive downgrade. Creation accepts localSecretRef, the ID of an existing credential in the current principal/project local vault. Its value is resolved server-side and never returned to the agent. No plaintext reveal operation is exposed.',
      },
    ];
    registerTools(
      this.registry,
      tools.map((tool) => ({
        name: tool.name,
        group: WORKSPACE_TOOL_GROUP,
        description: tool.description,
        parametersSchema: { ...z.toJSONSchema(tool.schema, { io: 'input' }), type: 'object' },
        execute: async (input: Record<string, unknown>, _signal, scope) => {
          const projectId = z.uuid().parse(scope?.projectId);
          const parameters = Object.fromEntries(Object.entries(input).filter(([key]) => !key.startsWith('__active')));
          return this.administration.execute(projectId, tool.group, parameters, scope?.memoryPrincipal ?? undefined);
        },
      })),
    );
  }
}
