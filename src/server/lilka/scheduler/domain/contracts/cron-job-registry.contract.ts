export type CronJobConfig = {
  subscriberId: string;
  cronExpression: string;
  timezone?: string;
  scheduledAt?: string;
};

export abstract class CronJobRegistryContract {
  state(_subscriberId: string): { registered: boolean; nextFireAt: string | null } {
    return { registered: false, nextFireAt: null };
  }
  abstract register(config: CronJobConfig): void;
  abstract update(config: CronJobConfig): void;
  abstract unregister(subscriberId: string): void;
}
