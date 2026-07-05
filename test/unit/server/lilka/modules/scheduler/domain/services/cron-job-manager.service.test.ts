import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { type CronTickEvent, CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { CronJobManagerService } from '@/server/lilka/scheduler/domain/services/cron-job-manager.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('CronJobManagerService', () => {
  let schedule: {
    schedule: ReturnType<typeof mock>;
    unschedule: ReturnType<typeof mock>;
    unscheduleAll: ReturnType<typeof mock>;
  };
  let tickHandler: { handle: ReturnType<typeof mock> };
  let tickCallbacks: Map<string, () => void>;
  let service: CronJobManagerService;

  beforeEach(() => {
    tickCallbacks = new Map();
    schedule = {
      schedule: mock((subscriberId: string, _config: { cronExpression: string; timezone?: string }, onTick: () => void) => {
        tickCallbacks.set(subscriberId, onTick);
        return true;
      }),
      unschedule: mock(() => {}),
      unscheduleAll: mock(() => {}),
    };
    tickHandler = { handle: mock(async () => {}) };

    service = new CronJobManagerService(
      createPinoLoggerMock() as any,
      schedule as any,
      { get: mock((token) => (token === CronTickHandlerContract ? tickHandler : null)) } as any,
    );
  });

  it('registers a cron job with the scheduler', () => {
    service.register({
      subscriberId: 'job-1',
      cronExpression: '0 * * * *',
      timezone: 'UTC',
    });

    expect(schedule.schedule).toHaveBeenCalledWith('job-1', { cronExpression: '0 * * * *', timezone: 'UTC' }, expect.any(Function));
  });

  it('skips duplicate registration for the same subscriber', () => {
    service.register({ subscriberId: 'job-1', cronExpression: '0 * * * *' });
    service.register({ subscriberId: 'job-1', cronExpression: '*/5 * * * *' });

    expect(schedule.schedule).toHaveBeenCalledTimes(1);
  });

  it('updates a cron job by rescheduling it', () => {
    service.register({ subscriberId: 'job-1', cronExpression: '0 * * * *' });

    service.update({ subscriberId: 'job-1', cronExpression: '*/15 * * * *', timezone: 'Europe/London' });

    expect(schedule.unschedule).toHaveBeenCalledWith('job-1');
    expect(schedule.schedule).toHaveBeenCalledTimes(2);
    expect(schedule.schedule).toHaveBeenLastCalledWith('job-1', { cronExpression: '*/15 * * * *', timezone: 'Europe/London' }, expect.any(Function));
  });

  it('unregisters a cron job', () => {
    service.register({ subscriberId: 'job-1', cronExpression: '0 * * * *' });

    service.unregister('job-1');

    expect(schedule.unschedule).toHaveBeenCalledWith('job-1');
  });

  it('dispatches tick events to the tick handler', async () => {
    service.register({ subscriberId: 'job-1', cronExpression: '0 9 * * *' });

    tickCallbacks.get('job-1')?.();
    await Promise.resolve();

    expect(tickHandler.handle).toHaveBeenCalledWith({
      subscriberId: 'job-1',
      cronExpression: '0 9 * * *',
    } satisfies CronTickEvent);
  });
});
