export type CronTickEvent = {
  subscriberId: string;
  cronExpression: string;
};

export abstract class CronTickHandlerContract {
  abstract handle(event: CronTickEvent): void | Promise<void>;
}
