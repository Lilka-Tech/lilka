export type CloudPlatformAuth = {
  accessToken: string;
  tenantId: string;
};

export type StartCloudAgencyTaskRequest = {
  agencyId: string;
  projectId: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  auth: CloudPlatformAuth;
};

import type { CloudTaskDispatchPayload } from '../types/task.types';

export type CloudAgencyTaskPayload = CloudTaskDispatchPayload;

export abstract class CloudPlatformContract {
  abstract startAgencyTask(request: StartCloudAgencyTaskRequest): Promise<CloudAgencyTaskPayload>;
}
