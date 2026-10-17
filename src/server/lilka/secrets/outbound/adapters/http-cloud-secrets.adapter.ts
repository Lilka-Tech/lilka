import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { CloudSecretClientPort } from '../../domain/ports/cloud-secret-client.port';
import { RemotePlatformError, RemotePlatformSessionService, type RemoteSessionSnapshot } from '../../domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from '../../domain/services/remote-platform-transport.service';
import { SecretDirectoryPort } from '../../domain/services/secret-runtime-resolver.service';

type Scope = 'project' | 'user_project' | 'user' | 'shared';
@Injectable()
export class HttpCloudSecretsAdapter extends CloudSecretClientPort implements SecretDirectoryPort {
  constructor(
    private readonly sessions: RemotePlatformSessionService,
    private readonly transport: RemotePlatformTransport,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
  ) {
    super();
  }
  async captureRuntimeAccess(projectId?: string) {
    const snapshot = await this.sessions.capture();
    const binding = await this.projectAccess(snapshot, projectId);
    return { namespace: `managed:${snapshot.tenantId}:${snapshot.remoteUserId}:${binding.remoteId ?? 'personal'}:`, assertCurrent: binding.assertCurrent };
  }
  private async projectAccess(snapshot: RemoteSessionSnapshot, projectId?: string) {
    const project = projectId ? await this.projects.findOneBy({ id: projectId as never }) : undefined;
    await this.sessions.assertCurrent(snapshot);
    if (projectId && (!project?.remoteId || !project.syncEnabled || (project.ownerId && project.ownerId !== snapshot.principalId)))
      throw new UnauthorizedException('Connect this project to the remote account first');
    const remoteId = project?.remoteId ?? undefined;
    const ownerId = project?.ownerId;
    return {
      remoteId,
      assertCurrent: async () => {
        await this.sessions.assertCurrent(snapshot);
        if (projectId) {
          const current = await this.projects.findOneBy({ id: projectId as never });
          if (!current?.syncEnabled || current.remoteId !== remoteId || current.ownerId !== ownerId)
            throw new UnauthorizedException('Remote project binding changed');
          await this.sessions.assertCurrent(snapshot);
        }
      },
    };
  }
  private assertUser(snapshot: RemoteSessionSnapshot, userId: string) {
    if (userId !== snapshot.principalId) throw new UnauthorizedException('Remote secret principal mismatch');
  }
  private async list(snapshot: RemoteSessionSnapshot, scope: Scope, projectId?: string): Promise<any[]> {
    const binding = await this.projectAccess(snapshot, projectId);
    const remoteId = binding.remoteId;
    const procedure = { project: 'listProjectSecrets', user_project: 'listUserProjectSecrets', user: 'listUserSecrets', shared: 'listSecretsSharedWithMe' }[
      scope
    ];
    const values = await this.transport.rpc(snapshot, `projectSecretRouter.${procedure}`, remoteId ? { projectId: remoteId } : undefined);
    await binding.assertCurrent();
    if (!Array.isArray(values)) throw new Error('Invalid remote secret metadata');
    return values.filter(
      (value) =>
        value.status === 'active' && typeof value.name === 'string' && typeof (value.id ?? value.secretId) === 'string' && Number.isSafeInteger(value.version),
    );
  }
  private async find(scope: Scope, name: string, userId?: string, projectId?: string) {
    let snapshot: RemoteSessionSnapshot | undefined;
    try {
      snapshot = await this.sessions.capture();
      if (userId) this.assertUser(snapshot, userId);
      const value = (await this.list(snapshot, scope, projectId)).find((item) => item.name === name);
      return value ? (value.id ?? value.secretId) : null;
    } catch (error) {
      if (snapshot) await this.sessions.assertCurrent(snapshot);
      if (error instanceof RemotePlatformError || error instanceof UnauthorizedException) return null;
      throw error;
    } // A missing remote binding must not disable ordinary local credentials.
  }
  findProjectSecretId(projectId: string, name: string) {
    return this.find('project', name, undefined, projectId);
  }
  findUserProjectSecretId(userId: string, projectId: string, name: string) {
    return this.find('user_project', name, userId, projectId);
  }
  findUserSecretId(userId: string, name: string) {
    return this.find('user', name, userId);
  }
  findSharedSecretId(userId: string, name: string) {
    return this.find('shared', name, userId);
  }
  private async verify(scope: Scope, userId?: string, projectId?: string, secretId?: string) {
    const snapshot = await this.sessions.capture();
    if (userId) this.assertUser(snapshot, userId);
    const values = await this.list(snapshot, scope, projectId);
    const allowed = !secretId || values.some((value) => (value.id ?? value.secretId) === secretId);
    return { allowed, entitled: false, readAllowed: allowed, shared: scope === 'shared' ? allowed : undefined };
  }
  async verifyLink(projectId: string) {
    return { ...(await this.verify('project', undefined, projectId)), role: 'manager' as const };
  }
  verifyUserAccess(userId: string) {
    return this.verify('user', userId);
  }
  verifyUserProjectAccess(userId: string, projectId: string) {
    return this.verify('user_project', userId, projectId);
  }
  verifySharedAccess(userId: string, secretId: string) {
    return this.verify('shared', userId, undefined, secretId);
  }
  private async download(scope: Scope, secretId: string, userId?: string, projectId?: string) {
    const snapshot = await this.sessions.capture();
    if (userId) this.assertUser(snapshot, userId);
    const originalBinding = await this.projectAccess(snapshot, projectId);
    const metadata = (await this.list(snapshot, scope, projectId)).find((value) => (value.id ?? value.secretId) === secretId);
    if (!metadata) throw new UnauthorizedException('Remote secret is no longer available');
    const binding = await this.projectAccess(snapshot, projectId);
    const remoteId = binding.remoteId;
    const procedure = { project: 'revealProjectSecret', user_project: 'revealUserProjectSecret', user: 'revealUserSecret', shared: 'revealSharedSecret' }[
      scope
    ];
    const value = await this.transport.rpc(snapshot, `projectSecretRouter.${procedure}`, { secretId, ...(remoteId ? { projectId: remoteId } : {}) }, true);
    await binding.assertCurrent();
    await originalBinding.assertCurrent();
    if (typeof value?.value !== 'string') throw new Error('Invalid remote secret response');
    return { value: value.value, version: metadata.version };
  }
  downloadSecret(projectId: string, secretId: string) {
    return this.download('project', secretId, undefined, projectId);
  }
  downloadUserSecret(userId: string, secretId: string) {
    return this.download('user', secretId, userId);
  }
  downloadUserProjectSecret(userId: string, projectId: string, secretId: string) {
    return this.download('user_project', secretId, userId, projectId);
  }
  downloadSharedSecret(userId: string, secretId: string) {
    return this.download('shared', secretId, userId);
  }
}
