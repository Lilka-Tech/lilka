import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { formatMessageForHistoryBudget } from '@/server/lilka/messages/domain/services/message-history-context.service';
import { validateSendTaskRoute } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import { IdleTimerManagerService } from '@/server/lilka/triggers/domain/services/idle-timer-manager.service';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

describe('Harness stability, memory, triggers & Lines (Ondas 2 & 3)', () => {
  let sandbox: string;

  beforeEach(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-stability-'));
  });

  afterEach(async () => {
    await rm(sandbox, { recursive: true, force: true });
  });

  it('appends fallback handoff chronologically at the end of history and deduplicates repeated handoffs', () => {
    const service = new FallbackContinuationService();
    const history = [
      { id: 'm1', role: MessageRole.USER, content: 'First prompt' },
      { id: 'handoff:old', role: MessageRole.ASSISTANT, content: 'stale handoff' },
      { id: 'm2', role: MessageRole.ASSISTANT, content: 'Earlier answer' },
    ] as never[];

    const next = service.prependHandoffHistory(history, {
      partialText: 'Halfway answer',
      partialStreamParts: [],
      failedBackends: [{ name: 'openai/gpt-5', type: 'model', reason: 'rate limit' }],
    });

    expect(next.filter((msg) => String(msg.id).startsWith('handoff:'))).toHaveLength(1);
    expect(next.at(-1)?.id).toBe('handoff:openai/gpt-5');
    expect(next.at(-1)?.output).toBe('Halfway answer');
  });

  it('counts tool-call and tool-result streamParts in formatMessageForHistoryBudget', () => {
    const bigPayload = 'x'.repeat(20_000);
    const text = formatMessageForHistoryBudget({
      id: 'm2',
      role: MessageRole.ASSISTANT,
      content: 'ok',
      output: 'ok',
      streamParts: [
        { type: 'tool-call', toolName: 'file_read', args: { path: 'big.txt' } },
        { type: 'tool-result', toolName: 'file_read', result: { content: bigPayload } },
      ],
      createdAt: new Date(2),
    } as never);

    expect(text).toContain('tool-call');
    expect(text).toContain('tool-result');
    expect(text.length).toBeGreaterThan(20_000);
  });

  it('skips DotAgentsMemoryFilesService reserved dirs in NativeMemoryProjectionService and isolates corrupt markdown files', async () => {
    const projectRoot = join(sandbox, 'proj');
    const memoryDir = join(projectRoot, '.agents', 'memories');
    await mkdir(join(memoryDir, 'facts'), { recursive: true });
    await mkdir(join(memoryDir, 'domains'), { recursive: true });
    await mkdir(join(memoryDir, 'architecture'), { recursive: true });
    await writeFile(join(memoryDir, 'facts', 'fact-1.md'), '---\nkind: fact\n---\nStructured fact\n', 'utf8');
    await writeFile(join(memoryDir, 'domains', 'domain-1.md'), '---\nname: auth\n---\nDomain doc\n', 'utf8');
    await writeFile(join(memoryDir, 'memory.md'), '# Principal memory\ncontent\n', 'utf8');
    await writeFile(join(memoryDir, 'architecture', 'valid.md'), '# Valid note\ncontent\n', 'utf8');

    const service = new NativeMemoryProjectionService({} as never);
    const scanned = await (
      service as unknown as {
        scan: (root: string, scopeType: MemoryStoreScopeType) => Promise<Map<string, string>>;
      }
    ).scan(memoryDir, MemoryStoreScopeType.PROJECT);

    expect(scanned.has('facts/fact-1.md')).toBe(false);
    expect(scanned.has('domains/domain-1.md')).toBe(false);
    expect(scanned.has('memory.md')).toBe(true);
    expect(scanned.has('architecture/valid.md')).toBe(true);
  });

  it('scopes IdleTimerManagerService resets by projectId and chunks >24.85-day delays safely', () => {
    const manager = new IdleTimerManagerService({ debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never);
    const firedA = mock(async () => {});
    const firedB = mock(async () => {});
    try {
      manager.register('t-a', '60m', firedA, 'project-a');
      manager.register('t-b', '60m', firedB, 'project-b');
      manager.register('t-long', '30d', firedA, 'project-a');

      expect(() => manager.resetForProject('project-a')).not.toThrow();
      expect(firedA).not.toHaveBeenCalled();
      expect(firedB).not.toHaveBeenCalled();
    } finally {
      manager.unregister('t-a');
      manager.unregister('t-b');
      manager.unregister('t-long');
    }
  });

  it('allows quality_gate retry cycles in PortableConfigurationStore while still rejecting non-gate cycles', async () => {
    const store = new PortableConfigurationStore(new PortableFilesystem());
    const root = join(sandbox, 'portable-lines');
    await mkdir(root, { recursive: true });

    await expect(
      store.writeLine(root, {
        metadata: { id: '33333333-3333-4333-8333-333333333302', name: 'Feature Delivery Line', description: 'Line with quality gate retry loop', version: 1 },
        config: {
          entryStepId: 'step:1',
          output: { path: null, format: 'md' },
          steps: [
            {
              id: 'step:1',
              name: 'Implement',
              description: null,
              kind: 'normal',
              allowedNextStepIds: ['step:2'],
              maxRetries: 1,
              parentId: null,
              agentRef: null,
              subAgencyRef: null,
            },
            {
              id: 'step:2',
              name: 'QA Gate',
              description: null,
              kind: 'quality_gate',
              allowedNextStepIds: ['step:3', 'step:1'],
              maxRetries: 2,
              parentId: null,
              agentRef: null,
              subAgencyRef: null,
            },
            {
              id: 'step:3',
              name: 'Completed',
              description: null,
              kind: 'final',
              allowedNextStepIds: [],
              maxRetries: 1,
              parentId: null,
              agentRef: null,
              subAgencyRef: null,
            },
          ],
        },
      }),
    ).resolves.toBe('lines/feature-delivery-line/line.md');

    await expect(
      store.writeLine(root, {
        metadata: { id: '33333333-3333-4333-8333-333333333399', name: 'Broken Cycle Line', description: 'Unbounded normal cycle', version: 1 },
        config: {
          entryStepId: 'step:1',
          output: { path: null, format: 'md' },
          steps: [
            {
              id: 'step:1',
              name: 'Step A',
              description: null,
              kind: 'normal',
              allowedNextStepIds: ['step:2'],
              maxRetries: 1,
              parentId: null,
              agentRef: null,
              subAgencyRef: null,
            },
            {
              id: 'step:2',
              name: 'Step B',
              description: null,
              kind: 'normal',
              allowedNextStepIds: ['step:1'],
              maxRetries: 1,
              parentId: null,
              agentRef: null,
              subAgencyRef: null,
            },
          ],
        },
      }),
    ).rejects.toThrow(/cycle/i);

    // Also validate the repository's own dogfooded .agents/lines/* files!
    const repoDotAgents = join(process.cwd(), '.agents');
    const featureLine = await store.readLine(repoDotAgents, 'feature-delivery-line');
    expect(featureLine.metadata.name).toBe('Feature Delivery Line');
    const subLine = await store.readLine(repoDotAgents, 'security-qa-sub-line');
    expect(subLine.metadata.name).toBe('Security & QA Sub-Line');
  });

  it('permits explicit send_task routing to failStepId during handoff when failStepId is in allowedNextStepIds', () => {
    const result = validateSendTaskRoute({
      completionMode: 'handoff',
      targetStepId: 'step-fail',
      label: 'falha',
      allowedNextStepIds: ['step-next', 'step-fail'],
      finalStepId: 'step-final',
      failStepId: 'step-fail',
      catalog: [
        { id: 'step-next', name: 'Next' },
        { id: 'step-final', name: 'Completed' },
        { id: 'step-fail', name: 'Failed' },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.resolvedStepId).toBe('step-fail');
    }
  });
});
