export type CronJobConfig = {
  subscriberId: string;
  cronExpression: string;
  timezone?: string;
  scheduledAt?: string;
};

export abstract class CronJobRegistryContract {
  abstract register(config: CronJobConfig): void;
  abstract update(config: CronJobConfig): void;
  abstract unregister(subscriberId: string): void;
}
