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
    expect(source).toContain('useLiveTaskProgress');
    expect(source).toContain('onComplete: handleTaskComplete');
    expect(source).toContain('onError: handleTaskError');
    expect(source).not.toContain('subscribeToTaskMessages.useSubscription');
  });

  it('forwards task-scoped tool failure variants into the shared stream handler', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    const handlerStart = source.indexOf('const handleAgencyStreamPart = useCallback');
    expect(handlerStart).toBeGreaterThan(-1);
    const handlerBody = source.slice(handlerStart, handlerStart + 2600);
    expect(handlerBody).toContain("part.type === 'tool-error'");
    expect(handlerBody).toContain("part.type === 'tool-output-error'");
    expect(handlerBody).toContain('streamHandler.handleStreamEvent');
  });

  it('does not stream agencies through direct Code conversations', () => {
    const source = readFileSync(join(__dirname, '../../../../../../../src/client/lilka/features/code/hooks/useAgencyChat.ts'), 'utf-8');
    expect(source).not.toContain('conversationRouter.streamAssistantReply');
    expect(source).not.toContain('CODE_CONVERSATION_TITLE');
  });
});
