export type ProjectLinkRole = 'manager' | 'non_manager';

export interface ProjectLinkVerification {
  allowed: boolean;
  role: ProjectLinkRole | null;
  /** Whether the linked project's tenant currently holds the Pro (project_secrets) entitlement. */
  entitled: boolean;
}

/**
 * Cloud-side operations the desktop needs to link a project and pull secret values. Abstracted as a
 * port so the desktop cache/link flow is unit-testable without a live cloud client.
 */
export abstract class CloudSecretClientPort {
  /** Verifies membership + plan for the project id read from `.agents` (AD-004). */
  abstract verifyLink(projectId: string): Promise<ProjectLinkVerification>;
  /** Downloads the plaintext value for a secret; only called after a successful verification. */
  abstract downloadSecret(projectId: string, secretId: string): Promise<{ value: string; version: number }>;
}
