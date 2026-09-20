import { describe, expect, it } from 'bun:test';
import {
  getPauseReason,
  getTriggerExecutionStatus,
  getTriggerIssues,
  groupTriggersByType,
  isTriggerIncomplete,
  triggerTargetLabel,
  triggerTypeLabel,
} from '@/client/lilka/features/console/triggerPresentation';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

function trigger(overrides: Partial<TriggerResponse> = {}): TriggerResponse {
  return {
    id: crypto.randomUUID(),
    type: TriggerType.FILE_WATCH,
    name: 'Watcher',
    folderPath: '/tmp/project',
    agencyId: 'agency-1',
    agentId: null,
    isActive: true,
    watchForAdditions: true,
    watchForModifications: true,
    filePattern: null,
    cronExpression: null,
    timezone: null,
    conversationId: null,
    resumePrompt: null,
    runOnce: false,
    ...overrides,
  };
}

const lookup = {
  agencyNameById: new Map([['agency-1', 'QA Agency']]),
  agentNameById: new Map([['agent-1', 'Reviewer']]),
};

describe('triggerPresentation', () => {
  it('flags incomplete file-watch triggers', () => {
    const incomplete = trigger({ folderPath: null, agencyId: null });
    expect(isTriggerIncomplete(incomplete, lookup)).toBe(true);
    expect(getTriggerIssues(incomplete, lookup).map((issue) => issue.message)).toEqual(['File or folder path is not set.', 'No linked agency.']);
  });

  it('explains paused triggers and execution blockers', () => {
    const paused = trigger({ isActive: false });
    expect(getPauseReason(paused, lookup)).toContain('Manually paused');
    expect(getTriggerExecutionStatus(paused, lookup)).toContain('Will not run');

    const broken = trigger({ agencyId: 'missing-agency' });
    expect(getTriggerExecutionStatus(broken, lookup)).toContain('Linked agency not found');
  });

  it('groups triggers by type in stable order', () => {
    const groups = groupTriggersByType([
      trigger({ type: TriggerType.CRON, cronExpression: '0 9 * * *' }),
      trigger({ type: TriggerType.FILE_WATCH }),
      trigger({ type: TriggerType.AGENT_RESPONSE_COMPLETE, agencyId: 'agency-1', folderPath: null }),
      trigger({ type: TriggerType.CONVERSATION_END, agencyId: 'agency-1', folderPath: null }),
    ]);

    expect(groups.map((group) => group.type)).toEqual([
      TriggerType.FILE_WATCH,
      TriggerType.CRON,
      TriggerType.AGENT_RESPONSE_COMPLETE,
      TriggerType.CONVERSATION_END,
    ]);
    expect(triggerTypeLabel(TriggerType.AGENT_RESPONSE_COMPLETE)).toBe('Agent response');
    expect(triggerTypeLabel(TriggerType.ERROR_DETECTED)).toBe('Error detected');
  });

  it('resolves cron and event targets distinctly', () => {
    expect(triggerTargetLabel(trigger({ type: TriggerType.CRON, cronExpression: '0 9 * * *', agencyId: 'agency-1', folderPath: null }), lookup)).toBe(
      'QA Agency',
    );

    expect(triggerTargetLabel(trigger({ type: TriggerType.TASK_COMPLETE, agencyId: null, agentId: 'agent-1', folderPath: null }), lookup)).toBe('Reviewer');
  });
});
