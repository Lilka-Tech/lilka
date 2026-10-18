import { z } from 'zod';

const id = z.string().min(1).max(256);
const mapping = z.record(z.string(), z.string());
const branch = (action: string, fields: Record<string, z.ZodType> = {}) => z.object({ action: z.literal(action), ...fields }).strict();
export const CloudAdminSchema = z.union([
  branch('listSecrets'),
  branch('getSecretMaintenanceStatus'),
  branch('createSecret', { name: z.string().regex(/^[A-Z][A-Z0-9_]{1,127}$/), localSecretRef: id }),
  branch('rotateSecret', { secretId: id, localSecretRef: id }),
  branch('revokeSecret', { secretId: id }),
  branch('listDeployments'),
  branch('listRuns'),
  branch('createDeployment', { name: z.string().min(1).max(100) }),
  branch('updateDeployment', { id, name: z.string().min(1).max(100).optional(), status: z.enum(['active', 'inactive']).optional() }),
  branch('listRevisions', { id }),
  branch('createRevision', { id, artifactDigest: z.string().min(1), policy: z.record(z.string(), z.unknown()).optional(), bindings: mapping.optional() }),
  branch('activateDeployment', { id, revisionId: id }),
  branch('getRun', { id }),
  branch('cancelRun', { id }),
  branch('createRun', { deploymentId: id, input: z.record(z.string(), z.unknown()).default({}), requestKey: z.string().min(1).max(200) }),
]);
export const WebhookAdminSchema = z.union([
  branch('list'),
  branch('create', { deploymentRevisionId: id, provider: z.enum(['generic', 'datadog']).optional(), mapping: mapping.optional() }),
  branch('update', { id, mapping: mapping.optional(), retentionDays: z.number().int().min(1).max(365).optional() }),
  branch('rotate', { id, overlapSeconds: z.number().int().min(0).max(86400).default(0) }),
  branch('preview', { id, payload: z.record(z.string(), z.unknown()) }),
  branch('history', { id }),
  branch('disable', { id }),
]);
const writableSecretScope = z.enum(['project', 'user_project', 'user']).default('project');
export const ManagedSecretAdminSchema = z.union([
  branch('list', { scope: z.enum(['project', 'user_project', 'user', 'shared']).default('project') }),
  branch('create', { scope: writableSecretScope, name: z.string().min(1).max(128), localSecretRef: id }),
  branch('revoke', { scope: writableSecretScope, secretId: id }),
  branch('share', { scope: z.literal('user'), secretId: id, granteeUserId: id }),
  branch('unshare', { scope: z.literal('user'), secretId: id, granteeUserId: id }),
  branch('listShares', { scope: z.literal('user'), secretId: id }),
]);
export const RemoteAdminRequestSchema = z
  .object({ projectId: z.uuid(), group: z.enum(['cloud', 'webhook', 'secret']), input: z.record(z.string(), z.unknown()) })
  .strict();
export function parseRemoteAction(group: 'cloud' | 'webhook' | 'secret', input: unknown): Record<string, unknown> & { action: string } {
  return (group === 'cloud' ? CloudAdminSchema : group === 'webhook' ? WebhookAdminSchema : ManagedSecretAdminSchema).parse(input) as Record<
    string,
    unknown
  > & { action: string };
}
