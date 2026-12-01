import { Injectable, UnauthorizedException } from '@nestjs/common';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';

export type RemoteSessionSnapshot = Readonly<{
  generation: number;
  principalId: string;
  remoteUserId: string;
  externalPrincipalId: string;
  tenantId: string;
  accessToken: string;
}>;

import { platformRpcError, RemotePlatformError, remotePlatformOrigin } from './remote-platform-session.helpers';

export { platformRpcError, RemotePlatformError, remotePlatformOrigin } from './remote-platform-session.helpers';

export async function platformRequest(
  auth: { accessToken: string; tenantId: string },
  request: { method: string; path: string; body?: unknown; headers?: Record<string, string> },
): Promise<any> {
  if (!request.path.startsWith('/') || request.path.startsWith('//') || request.path.includes('\\')) throw new Error('Invalid platform path');
  let response: Response;
  try {
    response = await fetch(`${remotePlatformOrigin()}${request.path}`, {
      method: request.method,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        authorization: `Bearer ${auth.accessToken}`,
        'x-lilka-tenant-id': auth.tenantId,
        'content-type': 'application/json',
        ...(request.headers?.['idempotency-key'] ? { 'idempotency-key': request.headers['idempotency-key'] } : {}),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
  } catch {
    throw new RemotePlatformError(0);
  }
  if (!response.ok) {
    if (request.path.startsWith('/trpc/')) {
      let body: any;
      try {
        body = await response.json();
      } catch {
        throw new RemotePlatformError(response.status, true);
      }
      throw platformRpcError(body?.error, response.status);
    }
    throw new RemotePlatformError(response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new RemotePlatformError(502, true);
  }
}

/** Volatile credentials, bound by the API identity and current installation principal. */
@Injectable()
export class RemotePlatformSessionService {
  private generation = 0;
  private revision = 0;
  private current?: RemoteSessionSnapshot;
  constructor(private readonly settings: GetOrCreateDefaultUserSettingsUseCase) {}
  async syncSession(input: { accessToken: string | null; tenantId: string | null; clientRevision?: number }) {
    if (input.clientRevision === undefined && this.revision > 0) return { ready: false };
    if (input.clientRevision !== undefined) {
      if (!Number.isSafeInteger(input.clientRevision) || input.clientRevision <= this.revision) return { ready: false };
      this.revision = input.clientRevision;
    }
    const generation = ++this.generation;
    this.current = undefined;
    if (!input.accessToken || !input.tenantId) return { ready: false };
    const identity = await platformRequest({ accessToken: input.accessToken, tenantId: input.tenantId }, { method: 'GET', path: '/v1/desktop/session' });
    const settings = await this.settings.execute();
    if (
      generation !== this.generation ||
      !settings.activeAccountId ||
      identity.userId !== settings.activeAccountId ||
      identity.tenantId !== input.tenantId ||
      typeof identity.principalId !== 'string' ||
      !identity.principalId
    )
      throw new UnauthorizedException('Remote session identity changed');
    this.current = Object.freeze({
      generation,
      principalId: settings.activeAccountId,
      remoteUserId: identity.userId,
      externalPrincipalId: identity.principalId,
      tenantId: identity.tenantId,
      accessToken: input.accessToken,
    });
    return { ready: true };
  }
  async capture(): Promise<RemoteSessionSnapshot> {
    const snapshot = this.current;
    if (!snapshot) throw new UnauthorizedException('Connect the remote account before using managed resources');
    await this.assertCurrent(snapshot);
    return snapshot;
  }
  async assertCurrent(snapshot: RemoteSessionSnapshot) {
    const settings = await this.settings.execute();
    if (this.current !== snapshot || this.generation !== snapshot.generation || settings.activeAccountId !== snapshot.principalId)
      throw new UnauthorizedException('Remote session identity changed');
  }
}
