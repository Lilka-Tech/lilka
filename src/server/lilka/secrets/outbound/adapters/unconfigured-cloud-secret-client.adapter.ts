import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CloudSecretClientPort, type ProjectLinkVerification, type UserSecretAccessVerification } from '../../domain/ports/cloud-secret-client.port';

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

  async verifyUserAccess(_userId: string): Promise<UserSecretAccessVerification> {
    return { allowed: false, entitled: false };
  }

  async downloadUserSecret(_userId: string, _secretId: string): Promise<{ value: string; version: number }> {
    throw new ServiceUnavailableException('Cloud secret client is not configured');
  }

  async verifySharedAccess(_userId: string, _secretId: string): Promise<UserSecretAccessVerification> {
    return { allowed: false, entitled: false, shared: false };
  }

  async downloadSharedSecret(_userId: string, _secretId: string): Promise<{ value: string; version: number }> {
    throw new ServiceUnavailableException('Cloud secret client is not configured');
  }

  async verifyUserProjectAccess(_userId: string, _projectId: string): Promise<UserSecretAccessVerification> {
    return { allowed: false, entitled: false };
  }

  async downloadUserProjectSecret(_userId: string, _projectId: string, _secretId: string): Promise<{ value: string; version: number }> {
    throw new ServiceUnavailableException('Cloud secret client is not configured');
  }
}
