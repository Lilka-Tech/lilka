import { describe, expect, it } from 'bun:test';
import { TaskExecutionVenueService } from '@/server/lilka/tasks/domain/services/task-execution-venue.service';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

describe('TaskExecutionVenueService', () => {
  const service = new TaskExecutionVenueService();

  it('defaults to cloud when agency is cloud-enabled and platform auth is present', () => {
    expect(
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: true },
      ),
    ).toBe('cloud');
  });

  it('forces local execution when requested', () => {
    expect(
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          executionVenue: 'local',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: true },
      ),
    ).toBe('local');
  });

  it('rejects explicit cloud execution when agency is not cloud-enabled', () => {
    expect(() =>
      service.resolve(
        {
          type: TaskType.AGENCY,
          agencyId: 'agency-1',
          executionVenue: 'cloud',
          platformAuth: { accessToken: 'token', tenantId: '00000000-0000-4000-8000-000000000001' },
        },
        { cloudEnabled: false },
      ),
    ).toThrow('Agency is not configured for cloud execution');
  });
});
