export type IdleTimerTickEvent = {
  subscriberId: string;
};

export abstract class IdleTimerTickHandlerContract {
  abstract handle(event: IdleTimerTickEvent): void | Promise<void>;
}
