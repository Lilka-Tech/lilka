export type CronScheduleConfig = {
  cronExpression: string;
  timezone?: string;
};

export abstract class CronScheduleContract {
  abstract schedule(subscriberId: string, config: CronScheduleConfig, onTick: () => void): boolean;
  abstract unschedule(subscriberId: string): void;
  abstract unscheduleAll(): void;
}
