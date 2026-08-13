export abstract class IdleTimerRegistryContract {
  abstract register(subscriberId: string, duration: string): void;
  abstract update(subscriberId: string, duration: string): void;
  abstract unregister(subscriberId: string): void;
  abstract resetAll(): void;
}
