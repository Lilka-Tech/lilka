export type CronScheduleConfig = {
  cronExpression: string;
  timezone?: string;
  scheduledAt?: string;
};

export abstract class CronScheduleContract {
  nextFireAt(_subscriberId: string): string | null {
    return null;
  }
  abstract schedule(subscriberId: string, config: CronScheduleConfig, onTick: () => void): boolean;
  abstract unschedule(subscriberId: string): void;
  abstract unscheduleAll(): void;
}
