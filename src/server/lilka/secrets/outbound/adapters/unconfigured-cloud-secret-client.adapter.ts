import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CloudSecretClientPort, type ProjectLinkVerification } from '../../domain/ports/cloud-secret-client.port';

/**
 * Default cloud client binding used when no live cloud transport is configured (e.g. offline or in
 * tests). It fails closed: link verification denies and downloads are rejected, so no secret is ever
 * cached without a real verification (SEC-13). Production wiring replaces this with a real client.
 */
@Injectable()
export class UnconfiguredCloudSecretClient extends CloudSecretClientPort {
  async verifyLink(_projectId: string): Promise<ProjectLinkVerification> {
    return { allowed: false, role: null, entitled: false };
  }

  async downloadSecret(_projectId: string, _secretId: string): Promise<{ value: string; version: number }> {
    throw new ServiceUnavailableException('Cloud secret client is not configured');
  }
}
