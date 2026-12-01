/** Domain-facing surface of the ACP process manager used by warm-session cleanup. */
export abstract class AcpProcessManagerContract {
  abstract recordShutdownCleanupFailure(error: unknown): void;
}
