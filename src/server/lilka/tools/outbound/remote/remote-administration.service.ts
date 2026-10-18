import { createHash } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { RemotePlatformSessionService } from '@/server/lilka/secrets/domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from '@/server/lilka/secrets/domain/services/remote-platform-transport.service';
import { parseRemoteAction } from './remote-administration.schema';

export function redactRemoteAdministration(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactRemoteAdministration);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !/^(secret|secretHash|previousSecretHash|value|plaintext|accessToken|refreshToken|authorization|apiKey|vaultRef|payload|canonicalInput|outcome|output|logs|snapshot|raw)$/i.test(
            key,
          ),
      )
      .map(([key, item]) => [key, redactRemoteAdministration(item)]),
  );
}

@Injectable()
export class RemoteAdministrationService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly modules: ModuleRef,
  ) {}
  async execute(projectId: string, group: 'cloud' | 'webhook' | 'secret', raw: unknown, expectedPrincipal?: string): Promise<unknown> {
    const input = parseRemoteAction(group, raw);
    const sessions = this.modules.get(RemotePlatformSessionService, { strict: false });
    const transport = this.modules.get(RemotePlatformTransport, { strict: false });
    const vault = this.modules.get(LocalSecretVaultService, { strict: false });
    const session = await sessions.capture();
    if (expectedPrincipal && expectedPrincipal !== session.principalId) throw new ForbiddenException('Active account changed before remote administration');
    const project = await this.projects.findOneBy({ id: projectId as never });
    if (!project?.remoteId || !project.syncEnabled || (project.ownerId && project.ownerId !== session.principalId))
      throw new ForbiddenException('Active project has no authorized remote binding');
    const remoteProjectId = project.remoteId;
    const assertCurrent = async () => {
      await sessions.assertCurrent(session);
      const latest = await this.projects.findOneBy({ id: projectId as never });
      if (!latest?.syncEnabled || latest?.remoteId !== remoteProjectId || latest?.ownerId !== project.ownerId)
        throw new ForbiddenException('Remote project binding changed');
    };
    const request = async (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, headers?: Record<string, string>) => {
      await assertCurrent();
      const result = await transport.request(session, { method, path, ...(body === undefined ? {} : { body }), ...(headers ? { headers } : {}) });
      await assertCurrent();
      return result as any;
    };
    const { action, ...fields } = input;
    const segment = (value: unknown) => encodeURIComponent(String(value));
    let result: any;
    if (group === 'secret') {
      const secretScope = String(fields.scope);
      const names =
        secretScope === 'project'
          ? { list: 'listProjectSecrets', create: 'createProjectSecret', revoke: 'revokeProjectSecret' }
          : secretScope === 'user_project'
            ? { list: 'listUserProjectSecrets', create: 'createUserProjectSecret', revoke: 'revokeUserProjectSecret' }
            : secretScope === 'shared'
              ? { list: 'listSecretsSharedWithMe' }
              : {
                  list: 'listUserSecrets',
                  create: 'createUserSecret',
                  revoke: 'revokeUserSecret',
                  share: 'shareSecret',
                  unshare: 'unshareSecret',
                  listShares: 'listSecretShares',
                };
      const procedure = (names as Record<string, string>)[action];
      if (!procedure) throw new ForbiddenException('Operation is unavailable for this secret scope');
      const payload: Record<string, unknown> = { ...fields };
      delete payload.scope;
      if (secretScope === 'project' || secretScope === 'user_project') payload.projectId = remoteProjectId;
      if (action === 'create') {
        payload.value = await vault.revealUserProjectSecret(session.principalId, projectId, String(fields.localSecretRef));
        delete payload.localSecretRef;
      }
      if (['share', 'unshare', 'listShares'].includes(action)) {
        const owned = await request('GET', '/trpc/projectSecretRouter.listUserSecrets');
        if (!Array.isArray(owned) || !owned.some((row: any) => row.id === fields.secretId))
          throw new ForbiddenException('Secret is not owned by the active account');
      }
      result =
        action === 'list' || action === 'listShares'
          ? await request(
              'GET',
              `/trpc/projectSecretRouter.${procedure}${Object.keys(payload).length ? `?input=${encodeURIComponent(JSON.stringify(payload))}` : ''}`,
            )
          : await request('POST', `/trpc/projectSecretRouter.${procedure}`, payload);
    } else if (group === 'webhook') {
      const base = '/v1/webhooks';
      if (action === 'list') result = (await request('GET', base)).filter((row: any) => (row.projectId ?? row.trigger?.projectId) === remoteProjectId);
      else {
        if (action !== 'create') {
          const rows = await request('GET', base);
          if (!Array.isArray(rows) || !rows.some((row: any) => row.id === fields.id && (row.projectId ?? row.trigger?.projectId) === remoteProjectId))
            throw new ForbiddenException('Webhook is not in the active remote project');
        }
        const { id, ...body } = fields;
        const suffix: Record<string, string> = { rotate: 'rotate-secret', preview: 'test', history: 'deliveries', disable: 'disable' };
        result = await request(
          action === 'history' ? 'GET' : action === 'update' ? 'PATCH' : 'POST',
          action === 'create' ? base : `${base}/${segment(id)}${suffix[action] ? `/${suffix[action]}` : ''}`,
          action === 'create' ? { ...body, projectId: remoteProjectId } : action === 'preview' ? body.payload : action === 'history' ? undefined : body,
        );
        if (action === 'preview') result = { valid: true, mappedKeys: Object.keys(result?.canonicalInput ?? {}) };
        if (typeof result?.secret === 'string') {
          await assertCurrent();
          const ref = await vault.createUserProjectSecret(
            session.principalId,
            projectId,
            `WEBHOOK_${String(result.endpoint?.id ?? fields.id).replaceAll('-', '_')}_${crypto.randomUUID().replaceAll('-', '_')}`.toUpperCase(),
            result.secret,
          );
          await assertCurrent();
          result = { endpoint: result.endpoint, credentialRef: ref.id, credentialName: ref.name };
        }
      }
    } else {
      const base = '/v1/cloud';
      if (action === 'getSecretMaintenanceStatus') {
        const status = await request('GET', `${base}/secrets/maintenance-status`);
        const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
        result = { counts: { reserved: count(status?.counts?.reserved), promoted: count(status?.counts?.promoted), retired: count(status?.counts?.retired) }, cleanupFailures: count(status?.cleanupFailures), lastCheckedAt: typeof status?.lastCheckedAt === 'string' ? status.lastCheckedAt : null };
      } else if (action === 'listSecrets') result = await request('GET', `${base}/secrets`);
      else if (['createSecret', 'rotateSecret'].includes(action)) {
        await assertCurrent();
        const value = await vault.revealUserProjectSecret(session.principalId, projectId, String(fields.localSecretRef));
        result =
          action === 'createSecret'
            ? await request('POST', `${base}/secrets`, { name: fields.name, value })
            : await request('POST', `${base}/secrets/${segment(fields.secretId)}/rotate`, { value });
      } else if (action === 'revokeSecret') result = await request('POST', `${base}/secrets/${segment(fields.secretId)}/revoke`, {});
      else if (action === 'listRuns')
        result = (await request('GET', `${base}/runs`)).filter((row: any) => (row.projectId ?? row.trigger?.projectId) === remoteProjectId);
      else if (action === 'listDeployments') result = await request('GET', `${base}/deployments`);
      else if (action === 'createDeployment') result = await request('POST', `${base}/deployments`, fields);
      else if (action === 'createRun')
        result = await request(
          'POST',
          `${base}/runs`,
          { deploymentId: fields.deploymentId, projectId: remoteProjectId, input: fields.input },
          {
            'idempotency-key': `desktop:${createHash('sha256')
              .update(JSON.stringify([projectId, fields.requestKey]))
              .digest('hex')}`,
          },
        );
      else if (['getRun', 'cancelRun'].includes(action)) {
        const run = await request('GET', `${base}/runs/${segment(fields.id)}`);
        if ((run?.projectId ?? run?.trigger?.projectId) !== remoteProjectId) throw new ForbiddenException('Run is not in the active remote project');
        result = action === 'getRun' ? run : await request('POST', `${base}/runs/${segment(fields.id)}/cancel`, {});
      } else {
        const { id, ...body } = fields;
        if (action === 'updateDeployment') result = await request('PATCH', `${base}/deployments/${segment(id)}`, body);
        else if (action === 'listRevisions') result = await request('GET', `${base}/deployments/${segment(id)}/revisions`);
        else if (action === 'createRevision') result = await request('POST', `${base}/deployments/${segment(id)}/revisions`, body);
        else result = await request('POST', `${base}/deployments/${segment(id)}/activate`, body);
      }
    }
    await assertCurrent();
    return redactRemoteAdministration(result);
  }
}
