export type ProjectLinkRole = 'manager' | 'non_manager';

export interface ProjectLinkVerification {
  allowed: boolean;
  role: ProjectLinkRole | null;
  /** Whether the linked project's tenant currently holds the Pro (project_secrets) entitlement. */
  entitled: boolean;
}

/** Verification of a user's personal / shared secret access (membership + Pro entitlement). */
export interface UserSecretAccessVerification {
  allowed: boolean;
  /** Whether the user's tenant currently holds the Pro (project_secrets) entitlement. */
  entitled: boolean;
  /** For shared secrets, whether an active share grant exists for this user. */
  shared?: boolean;
}

/**
 * Cloud-side operations the desktop needs to link a project and pull secret values. Abstracted as a
 * port so the desktop cache/link flow is unit-testable without a live cloud client. Supports three
 * scopes: project-bound secrets, a user's personal secrets, and secrets shared with the user.
 */
export abstract class CloudSecretClientPort {
  /** Verifies membership + plan for the project id read from `.agents` (AD-004). */
  abstract verifyLink(projectId: string): Promise<ProjectLinkVerification>;
  /** Downloads the plaintext value for a project secret; only called after a successful verification. */
  abstract downloadSecret(projectId: string, secretId: string): Promise<{ value: string; version: number }>;

  /** Verifies the user still has Pro entitlement before pulling a personal secret. */
  abstract verifyUserAccess(userId: string): Promise<UserSecretAccessVerification>;
  /** Downloads the plaintext value for a user-scoped secret; only after a successful verification. */
  abstract downloadUserSecret(userId: string, secretId: string): Promise<{ value: string; version: number }>;

  /** Verifies an active share grant + entitlement before pulling a shared secret. */
  abstract verifySharedAccess(userId: string, secretId: string): Promise<UserSecretAccessVerification>;
  /** Downloads the plaintext value for a shared secret; only after a successful verification. */
  abstract downloadSharedSecret(userId: string, secretId: string): Promise<{ value: string; version: number }>;

  /** Verifies the user is still a member of the project and entitled before pulling a user-in-project secret. */
  abstract verifyUserProjectAccess(userId: string, projectId: string): Promise<UserSecretAccessVerification>;
  /** Downloads the plaintext value for a user-in-project secret; only after a successful verification. */
  abstract downloadUserProjectSecret(userId: string, projectId: string, secretId: string): Promise<{ value: string; version: number }>;
}
