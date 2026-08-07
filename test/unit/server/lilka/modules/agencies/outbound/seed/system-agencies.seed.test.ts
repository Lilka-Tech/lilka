import { describe, expect, it } from 'bun:test';
import {
  isLegacyImprovementCronTrigger,
  MEMORY_NOTIFICATION_STEP_DESCRIPTION,
  NOTIFICATION_STEP_NAME,
  SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION,
} from '@/server/lilka/agencies/outbound/seed/system-agencies.seed';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.prompt';
import { shouldMigrateImprovementManagerPrompt } from '@/server/lilka/agents/outbound/seed/improvement-manager-agent.seed';
import { MEMORY_MANAGER_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { shouldMigrateMemoryManagerPrompt } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.seed';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

describe('system agency notification steps', () => {
  it('defines a shared notification step name', () => {
    expect(NOTIFICATION_STEP_NAME).toBe('Inbox notification');
  });

  it('requires send_notification via subagent team in memory notification step', () => {
    expect(MEMORY_NOTIFICATION_STEP_DESCRIPTION).toContain('spawn_subagent_team');
    expect(MEMORY_NOTIFICATION_STEP_DESCRIPTION).toContain('send_notification');
  });

  it('requires send_notification via subagent team in self improvement notification step', () => {
    expect(SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION).toContain('spawn_subagent_team');
    expect(SELF_IMPROVEMENT_NOTIFICATION_STEP_DESCRIPTION).toContain('send_notification');
  });
});

describe('isLegacyImprovementCronTrigger', () => {
  it('matches active orphan improvement manager cron triggers', () => {
    expect(
      isLegacyImprovementCronTrigger({
        type: TriggerType.CRON,
        agencyId: null,
        name: 'Improvement Manager: Diariamente às 09:00',
        isActive: true,
      }),
    ).toBe(true);
  });

  it('ignores canonical self improvement cron triggers', () => {
    expect(
      isLegacyImprovementCronTrigger({
        type: TriggerType.CRON,
        agencyId: 'agency-id',
        name: 'Self Improvement (daily)',
        isActive: true,
      }),
    ).toBe(false);
  });
});

describe('shouldMigrateMemoryManagerPrompt', () => {
  it('migrates legacy prompts without the current version', () => {
    expect(
      shouldMigrateMemoryManagerPrompt(
        'You are the Memory Manager, a system agent responsible for organizing, maintaining, and extracting memories in the Lilka workspace.\n## Core Mandate: Multi-Level Replication\n## Memory Judgment Model',
      ),
    ).toBe(true);
  });

  it('skips prompts already on the inbox notification version', () => {
    expect(shouldMigrateMemoryManagerPrompt(`Some prompt content\n${MEMORY_MANAGER_PROMPT_VERSION}`)).toBe(false);
  });
});

describe('shouldMigrateImprovementManagerPrompt', () => {
  it('migrates legacy improvement manager prompts', () => {
    expect(
      shouldMigrateImprovementManagerPrompt(
        'You are the Improvement Manager, Lilka\n## Core Philosophy: The Skill-First Architecture\n## The Evidence Standard: Zero-Speculation',
      ),
    ).toBe(true);
  });

  it('skips prompts already on the inbox notification version', () => {
    expect(shouldMigrateImprovementManagerPrompt(`Some prompt content\n${IMPROVEMENT_MANAGER_PROMPT_VERSION}`)).toBe(false);
  });
});
