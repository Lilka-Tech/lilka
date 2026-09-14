import { expect, it } from 'bun:test';
import { behaviorHookRunCommand } from '@/server/shared/constants/behavior-hook-commands';
import {
  applyBehaviorHookDefaults,
  buildDefaultBehaviorHookHandlers,
  resolveBehaviorHookDefault,
  shouldMigrateBehaviorHookHandlers,
} from '@/server/shared/prompts/behavior-hook-defaults';

it('seeds memory Stop hook with an internal command handler', () => {
  const handlers = buildDefaultBehaviorHookHandlers('memory-extraction', 'codex.stop');
  expect(handlers[0]?.type).toBe('command');
  expect(handlers[0]?.command).toBe(behaviorHookRunCommand('memory-extraction'));
  expect(handlers[0]?.async).toBe(true);
});

it('enables memory Stop and Cron by default', () => {
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.stop')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.session-end')?.enabled).toBe(false);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.cron')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.session-start')?.enabled).toBe(false);
});

it('enables self-improvement Stop and Cron by default', () => {
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.stop')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.cron')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.session-end')?.enabled).toBe(false);
});

it('seeds session context SessionStart with the built-in command', () => {
  const handlers = buildDefaultBehaviorHookHandlers('session-context', 'codex.session-start');
  expect(handlers[0]?.command).toBe('@lilka/session-context');
  expect(handlers[0]?.async).toBe(false);
  expect(resolveBehaviorHookDefault('session-context', 'codex.session-start')?.enabled).toBe(true);
});

it('migrates legacy agency handlers', () => {
  expect(shouldMigrateBehaviorHookHandlers('memory-extraction', 'codex.stop', [{ type: 'agency', workflowMode: 'complex', prompt: 'legacy' }])).toBe(true);
});

it('applies command defaults during migration apply', () => {
  const next = applyBehaviorHookDefaults(
    {
      behaviorKey: 'self-improvement',
      nativeKey: 'codex.session-end',
      event: 'SessionEnd',
      kind: 'native',
      handlers: [{ type: 'agency', workflowMode: 'complex', prompt: '' }],
    },
    { force: true },
  );
  expect(next[0]?.type).toBe('command');
  expect(next[0]?.command).toBe(behaviorHookRunCommand('self-improvement'));
});
