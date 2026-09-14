import { expect, it } from 'bun:test';
import {
  applyBehaviorHookDefaults,
  buildDefaultBehaviorHookHandlers,
  resolveBehaviorHookDefault,
  shouldMigrateBehaviorHookHandlers,
} from '@/server/shared/prompts/behavior-hook-defaults';

it('seeds memory Stop hook with a behavior handler', () => {
  const handlers = buildDefaultBehaviorHookHandlers('memory-extraction', 'codex.stop');
  expect(handlers[0]?.type).toBe('behavior');
  expect(handlers[0]?.async).toBe(true);
});

it('runs memory SessionEnd synchronously by default', () => {
  const handlers = buildDefaultBehaviorHookHandlers('memory-extraction', 'codex.session-end');
  expect(handlers[0]?.type).toBe('behavior');
  expect(handlers[0]?.async).toBe(false);
});

it('enables memory Stop, Cron, and SessionEnd by default', () => {
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.stop')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.session-end')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.cron')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('memory-extraction', 'codex.session-start')?.enabled).toBe(false);
});

it('enables self-improvement Stop and Cron by default', () => {
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.stop')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.cron')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('self-improvement', 'codex.session-end')?.enabled).toBe(false);
});

it('enables chronicle Cron by default', () => {
  expect(resolveBehaviorHookDefault('chronicle', 'codex.cron')?.enabled).toBe(true);
  expect(resolveBehaviorHookDefault('chronicle', 'codex.stop')?.enabled).toBe(false);
});

it('seeds session context SessionStart without shell handlers', () => {
  const handlers = buildDefaultBehaviorHookHandlers('session-context', 'codex.session-start');
  expect(handlers).toEqual([]);
  expect(resolveBehaviorHookDefault('session-context', 'codex.session-start')?.enabled).toBe(true);
});

it('migrates legacy session-context command handlers', () => {
  expect(
    shouldMigrateBehaviorHookHandlers('session-context', 'codex.session-start', [
      { type: 'command', command: '@lilka/session-context', async: false },
    ]),
  ).toBe(true);
});

it('migrates legacy agency handlers', () => {
  expect(shouldMigrateBehaviorHookHandlers('memory-extraction', 'codex.stop', [{ type: 'agency', workflowMode: 'complex', prompt: 'legacy' }])).toBe(true);
});

it('migrates legacy command sentinel handlers', () => {
  expect(
    shouldMigrateBehaviorHookHandlers('memory-extraction', 'codex.stop', [
      { type: 'command', command: '@lilka/behavior-hook run memory-extraction', async: true },
    ]),
  ).toBe(true);
});

it('applies behavior defaults during migration apply', () => {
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
  expect(next[0]?.type).toBe('behavior');
});
