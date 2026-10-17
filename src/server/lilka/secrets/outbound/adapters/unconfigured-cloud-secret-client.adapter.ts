import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CloudSecretClientPort, type ProjectLinkVerification, type UserSecretAccessVerification } from '../../domain/ports/cloud-secret-client.port';

/**
 * Default cloud client binding used when no live cloud transport is configured (e.g. offline or in
 * tests). It fails closed: link verification denies and downloads are rejected, so no secret is ever
 * cached without a real verification (SEC-13). SecretsModule currently uses this binding;
 * a verified authenticated transport must be supplied before managed cloud secrets are available.
 */
@Injectable()
export class UnconfiguredCloudSecretClient extends CloudSecretClientPort {
  verifyLink(_projectId: string): Promise<ProjectLinkVerification> {
    return Promise.resolve({ allowed: false, role: null, entitled: false });
  }

  downloadSecret(_projectId: string, _secretId: string): Promise<{ value: string; version: number }> {
    return Promise.reject(new ServiceUnavailableException('Cloud secret client is not configured'));
  }

  verifyUserAccess(_userId: string): Promise<UserSecretAccessVerification> {
    return Promise.resolve({ allowed: false, entitled: false });
  }

  downloadUserSecret(_userId: string, _secretId: string): Promise<{ value: string; version: number }> {
    return Promise.reject(new ServiceUnavailableException('Cloud secret client is not configured'));
  }

  verifySharedAccess(_userId: string, _secretId: string): Promise<UserSecretAccessVerification> {
    return Promise.resolve({ allowed: false, entitled: false, shared: false });
  }

  downloadSharedSecret(_userId: string, _secretId: string): Promise<{ value: string; version: number }> {
    return Promise.reject(new ServiceUnavailableException('Cloud secret client is not configured'));
  }

  verifyUserProjectAccess(_userId: string, _projectId: string): Promise<UserSecretAccessVerification> {
    return Promise.resolve({ allowed: false, entitled: false });
  }

  downloadUserProjectSecret(_userId: string, _projectId: string, _secretId: string): Promise<{ value: string; version: number }> {
    return Promise.reject(new ServiceUnavailableException('Cloud secret client is not configured'));
  }
}
