import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CloudAgencyTaskPayload, CloudPlatformContract, type StartCloudAgencyTaskRequest } from '../../domain/contracts/cloud-platform.contract';

function resolvePlatformApiOrigin(): string {
  const configured = process.env.LILKA_CODING_AGENTS_API_URL?.trim() ?? process.env.LILKA_PLATFORM_API_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return 'http://127.0.0.1:3003';
}

@Injectable()
export class HttpCloudPlatformAdapter extends CloudPlatformContract {
  constructor(
    @InjectPinoLogger(HttpCloudPlatformAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async startAgencyTask(request: StartCloudAgencyTaskRequest): Promise<CloudAgencyTaskPayload> {
    const origin = resolvePlatformApiOrigin();
    const response = await fetch(`${origin}/v1/cloud/agencies/${encodeURIComponent(request.agencyId)}/runs`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${request.auth.accessToken}`,
        'x-lilka-tenant-id': request.auth.tenantId,
        'content-type': 'application/json',
        'idempotency-key': request.idempotencyKey,
      },
      body: JSON.stringify({
        projectId: request.projectId,
        payload: request.payload,
      }),
    });

    const body = (await response.json()) as { cloudTask: CloudAgencyTaskPayload; run?: { id: string } } | { error?: { message?: string }; message?: string };

    if (!response.ok) {
      const message =
        body && typeof body === 'object' && 'error' in body
          ? (body.error?.message ?? body.message)
          : body && typeof body === 'object' && 'message' in body
            ? body.message
            : undefined;
      this.logger.warn(`cloud start failed status=${response.status} agencyId="${request.agencyId}" message="${message ?? 'unknown'}"`);
      throw new Error(message ?? `Cloud task dispatch failed (${response.status})`);
    }

    if (!body || typeof body !== 'object' || !('cloudTask' in body) || !body.cloudTask) {
      throw new Error('Cloud task dispatch returned an invalid response');
    }

    return body.cloudTask;
  }
}
