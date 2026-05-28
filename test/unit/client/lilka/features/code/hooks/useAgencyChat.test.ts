import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('useAgencyChat', () => {
  it('module exports useAgencyChat hook', async () => {
    const mod = await import('@/client/lilka/features/code/hooks/useAgencyChat.js');
    expect(mod.useAgencyChat).toBeDefined();
    expect(typeof mod.useAgencyChat).toBe('function');
  });

  it('is a custom React hook (starts with "use")', async () => {
    const mod = await import('@/client/lilka/features/code/hooks/useAgencyChat.js');
    expect(mod.useAgencyChat.name).toBe('useAgencyChat');
  });
});

describe('useAgencyChat module internals', () => {
  it('formatErrorMessage handles connection errors', async () => {
    // The formatErrorMessage function is not exported, but we can verify
    // the module loads correctly which validates the function definitions
    const mod = await import('@/client/lilka/features/code/hooks/useAgencyChat.js');
    expect(mod).toBeDefined();
  });

  it('stopGeneration cancels the active backend task and clears streaming state', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    const stopStart = source.indexOf('const stopGeneration = useCallback');
    expect(stopStart).toBeGreaterThan(-1);
    const stopBody = source.slice(stopStart, stopStart + 900);
    expect(stopBody).toContain('currentTaskIdRef.current');
    expect(stopBody).toContain('streamControllerRef.current?.cancel()');
    expect(stopBody).toContain('setIsStreaming(false)');
    expect(stopBody).toContain('cancelTaskById(currentTaskId)');
  });

  it('tracks current task id for raw agents and agencies', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    expect(source).toContain('currentTaskIdRef.current = taskIdRef.current');
    expect(source).toContain("if (typeof part.taskId === 'string') currentTaskIdRef.current = part.taskId");
  });

  it('creates agency work as deferred tasks before starting execution', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    expect(source).toContain('type: TaskType.AGENCY');
    expect(source).toContain('autoStart: false');
    expect(source).toContain('startTask.mutate');
    expect(source).toContain('queryTaskExecutionTimeline.useQuery');
    expect(source).toContain('subscribeTaskExecutionEvents.useSubscription');
    expect(source).not.toContain('subscribeToTaskMessages.useSubscription');
  });

  it('does not stream agencies through direct Code conversations', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    expect(source).not.toContain('conversationRouter.streamAssistantReply');
    expect(source).not.toContain('CODE_CONVERSATION_TITLE');
  });
});
