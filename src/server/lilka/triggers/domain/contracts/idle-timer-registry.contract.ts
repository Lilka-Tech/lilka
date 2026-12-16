export abstract class IdleTimerRegistryContract {
  abstract register(subscriberId: string, duration: string, projectId?: string | null): void;
  abstract update(subscriberId: string, duration: string, projectId?: string | null): void;
  abstract unregister(subscriberId: string): void;
  abstract resetAll(): void;
  resetForProject?(projectId: string): void;
}
