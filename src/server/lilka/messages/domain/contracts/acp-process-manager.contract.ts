/** Domain-facing surface of the ACP process manager used by warm-session cleanup and delegation budgeting. */
export abstract class AcpProcessManagerContract {
  abstract recordShutdownCleanupFailure(error: unknown): void;
  abstract getResourceSnapshot?(): { active: number; limit: number };
}
