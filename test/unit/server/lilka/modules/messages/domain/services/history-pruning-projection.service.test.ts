import { describe, expect, it } from 'bun:test';
import type { ModelMessage } from 'ai';
import {
  estimateModelMessagesTokens,
  extractHistoryPruneCandidates,
  HistoryPruningProjectionService,
  NATIVE_ABSOLUTE_TOKEN_WATERMARK,
  NATIVE_HYSTERESIS_DELTA_TOKENS,
  NATIVE_WATERMARK_RATIO,
} from '@/server/lilka/messages/domain/services/history-pruning-projection.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function buildMultiStepMessages(stepCount: number, payloadChars: number, startIndex = 0): ModelMessage[] {
  const messages: ModelMessage[] = startIndex === 0 ? [{ role: 'user', content: 'Turn 1: investigate codebase' }] : [];
  for (let i = startIndex; i < startIndex + stepCount; i += 1) {
    messages.push({
      role: 'assistant',
      content: [
        { type: 'reasoning', text: `Thought step ${i}: ${'r'.repeat(400)}` },
        {
          type: 'tool-call',
          toolCallId: `step-${i}`,
          toolName: 'execute_tools',
          input: { name: 'run_shell', args: { command: `echo step-${i}` } },
        },
      ],
    } as ModelMessage);
    messages.push({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: `step-${i}`,
          toolName: 'execute_tools',
          output: { type: 'text', value: `output-${i}:${'X'.repeat(payloadChars)}` },
        },
      ],
    } as ModelMessage);
  }
  return messages;
}

describe('HistoryPruningProjectionService (KV-cache stable hysteresis & execute_tools unwrapping)', () => {
  it('exposes the updated native defaults (55% ratio, 200k cap, 40k hysteresis)', () => {
    expect(NATIVE_WATERMARK_RATIO).toBe(0.55);
    expect(NATIVE_ABSOLUTE_TOKEN_WATERMARK).toBe(200_000);
    expect(NATIVE_HYSTERESIS_DELTA_TOKENS).toBe(40_000);
  });

  it('unwraps execute_tools and execute_tool calls to extract inner toolName and filePathHint', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Read files' },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'execute_tools',
            input: { name: 'file_read', args: { path: 'src/app.ts' } },
          },
          {
            type: 'tool-call',
            toolCallId: 'c2',
            toolName: 'execute_tool',
            input: { name: 'file_read_range', arguments: { filePath: 'src/util.ts', startLine: 1, endLine: 40 } },
          },
          {
            type: 'tool-call',
            toolCallId: 'c3',
            toolName: 'execute_tools',
            input: { name: 'file_read', path: 'src/flat.ts' },
          },
        ],
      } as ModelMessage,
      {
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 'c1', toolName: 'execute_tools', output: { type: 'text', value: 'A'.repeat(200) } },
          { type: 'tool-result', toolCallId: 'c2', toolName: 'execute_tool', output: { type: 'text', value: 'B'.repeat(200) } },
          { type: 'tool-result', toolCallId: 'c3', toolName: 'execute_tools', output: { type: 'text', value: 'C'.repeat(200) } },
        ],
      } as ModelMessage,
    ];

    const candidates = extractHistoryPruneCandidates(messages);
    const byIdAndKind = (id: string, kind: string) => candidates.find((c) => c.toolCallId === id && c.kind === kind);

    expect(byIdAndKind('c1', 'tool-call-input')).toMatchObject({ toolName: 'file_read', filePathHint: 'src/app.ts' });
    expect(byIdAndKind('c1', 'tool-result')).toMatchObject({ toolName: 'file_read', filePathHint: 'src/app.ts' });
    expect(byIdAndKind('c2', 'tool-result')).toMatchObject({ toolName: 'file_read_range', filePathHint: 'src/util.ts' });
    expect(byIdAndKind('c3', 'tool-result')).toMatchObject({ toolName: 'file_read', filePathHint: 'src/flat.ts' });
  });

  it('runs native deterministic pruning without hookSink: drops old reasoning, deduplicates superseded execute_tools file_read, and masks >4 KiB outputs older than 6 steps', async () => {
    const service = new HistoryPruningProjectionService(createPinoLoggerMock() as any);
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Turn 1: read app' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Old turn 1 reasoning' },
          { type: 'tool-call', toolCallId: 'read-1', toolName: 'execute_tools', input: { name: 'file_read', args: { path: 'src/app.ts' } } },
        ],
      } as ModelMessage,
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'read-1', toolName: 'execute_tools', output: { type: 'text', value: 'V1:'.padEnd(5_000, 'a') } }],
      } as ModelMessage,
      ...buildMultiStepMessages(8, 5_000).slice(1),
      { role: 'user', content: 'Turn 2: re-read app' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Recent turn 2 reasoning' },
          { type: 'tool-call', toolCallId: 'read-2', toolName: 'execute_tools', input: { name: 'file_read', args: { path: 'src/app.ts' } } },
        ],
      } as ModelMessage,
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'read-2', toolName: 'execute_tools', output: { type: 'text', value: 'V2:'.padEnd(2_000, 'b') } }],
      } as ModelMessage,
      { role: 'user', content: 'Turn 3: finalize' },
    ];

    const msgTokens = estimateModelMessagesTokens(messages);
    const outcome = await service.pruneOutboundMessages({
      messages,
      contextWindow: Math.floor(msgTokens / 0.6),
      currentGoal: 'finalize',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-native-1',
    });

    expect(outcome.appliedOperations).toBeGreaterThan(0);
    expect(outcome.estimatedTokensAfter).toBeLessThan(outcome.estimatedTokensBefore);

    // Turn 1 reasoning dropped; Turn 2 (within latest 2 turns) reasoning preserved
    const turn1Assistant = outcome.messages[1]?.content as Array<{ type: string }>;
    expect(turn1Assistant.some((p) => p.type === 'reasoning')).toBe(false);
    const turn2Assistant = outcome.messages.at(-3)?.content as Array<{ type: string; text?: string }>;
    expect(turn2Assistant.some((p) => p.type === 'reasoning' && p.text === 'Recent turn 2 reasoning')).toBe(true);

    // Superseded execute_tools file_read replaced with 1-line pointer; latest read preserved
    const read1Result = (outcome.messages[2]?.content as Array<{ output: { value: string } }>)[0];
    expect(read1Result?.output.value).toBe('[pruned superseded file_read src/app.ts]');
    const read2Result = (outcome.messages.at(-2)?.content as Array<{ output: { value: string } }>)[0];
    expect(read2Result?.output.value).toStartWith('V2:');

    // Tool outputs older than 6 steps (>4 KiB) masked; recent outputs within last 6 steps preserved
    const findToolOutput = (id: string) => {
      for (const msg of outcome.messages) {
        if (msg.role !== 'tool' || !Array.isArray(msg.content)) continue;
        const hit = (msg.content as Array<{ toolCallId?: string; output?: { value?: string } }>).find((p) => p.toolCallId === id);
        if (hit) return hit.output?.value;
      }
      return undefined;
    };
    expect(findToolOutput('step-0')).toContain('[pruned tool_result: run_shell');
    expect(findToolOutput('step-1')).toContain('[pruned tool_result: run_shell');
    expect(findToolOutput('step-7')).toStartWith('output-7:');
  });

  it('re-applies frozenOps byte-for-byte across unpruned AI SDK steps within the 40k hysteresis band and merges monotonically after +40k', async () => {
    let hookCalls = 0;
    const emptyHookSink = {
      execute: async () => {
        hookCalls += 1;
        return { pruneOperations: [] };
      },
    };
    const service = new HistoryPruningProjectionService(createPinoLoggerMock() as any, emptyHookSink as never);
    const baseMessages = buildMultiStepMessages(8, 5_000);
    const baseTokens = estimateModelMessagesTokens(baseMessages);
    const overhead = Math.max(0, 205_000 - baseTokens);

    const findToolOutput = (msgs: readonly ModelMessage[], id: string) => {
      for (const msg of msgs) {
        if (msg.role !== 'tool' || !Array.isArray(msg.content)) continue;
        const hit = (msg.content as Array<{ toolCallId?: string; output?: { value?: string } }>).find((p) => p.toolCallId === id);
        if (hit) return hit.output?.value;
      }
      return undefined;
    };

    // First prune at 205k on a 1M context window (above 200k absolute cap)
    const firstPrune = await service.pruneOutboundMessages({
      messages: baseMessages,
      contextWindow: 1_000_000,
      staticOverheadTokens: overhead,
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-kv-stable',
    });
    expect(firstPrune.appliedOperations).toBeGreaterThan(0);
    expect(firstPrune.estimatedTokensBefore).toBe(baseTokens + overhead);
    expect(hookCalls).toBe(1);
    expect(findToolOutput(firstPrune.messages, 'step-0')).toContain('[pruned tool_result: run_shell');
    expect(findToolOutput(firstPrune.messages, 'step-1')).toContain('[pruned tool_result: run_shell');
    expect(findToolOutput(firstPrune.messages, 'step-2')).toStartWith('output-2:');

    // Step 9: AI SDK passes UNPRUNED messages + 1 new step (+~10k tokens, well below 40k hysteresis).
    // Even though step-2 is now 7 steps old (>6), frozenOps must be re-applied verbatim so the prefix is byte-for-byte identical!
    const step9Unpruned = [...baseMessages, ...buildMultiStepMessages(1, 30_000, 8)];
    const step9 = await service.pruneOutboundMessages({
      messages: step9Unpruned,
      contextWindow: 1_000_000,
      staticOverheadTokens: overhead,
      currentGoal: 'investigate',
      stepNumber: 9,
      isMidTurn: true,
      conversationId: 'conv-kv-stable',
    });
    expect(hookCalls).toBe(1);
    expect(step9.appliedOperations).toBe(firstPrune.appliedOperations);
    expect(JSON.stringify(step9.messages.slice(0, baseMessages.length))).toBe(JSON.stringify(firstPrune.messages));
    expect(findToolOutput(step9.messages, 'step-2')).toStartWith('output-2:');

    // Step 10: still below +40k from firstPrune.estimatedTokensBefore (~25k total growth) -> prefix stays byte-for-byte identical
    const step10Unpruned = [...step9Unpruned, ...buildMultiStepMessages(1, 35_000, 9)];
    const step10 = await service.pruneOutboundMessages({
      messages: step10Unpruned,
      contextWindow: 1_000_000,
      staticOverheadTokens: overhead,
      currentGoal: 'investigate',
      stepNumber: 10,
      isMidTurn: true,
      conversationId: 'conv-kv-stable',
    });
    expect(hookCalls).toBe(1);
    expect(JSON.stringify(step10.messages.slice(0, baseMessages.length))).toBe(JSON.stringify(firstPrune.messages));
    expect(findToolOutput(step10.messages, 'step-2')).toStartWith('output-2:');

    // Step 11: unpruned growth crosses >= 40,000 tokens -> computes fresh ops & merges monotonically with frozenOps
    const step11Unpruned = [...step10Unpruned, ...buildMultiStepMessages(2, 45_000, 10)];
    expect(estimateModelMessagesTokens(step11Unpruned) + overhead - firstPrune.estimatedTokensBefore).toBeGreaterThanOrEqual(40_000);
    const step11 = await service.pruneOutboundMessages({
      messages: step11Unpruned,
      contextWindow: 1_000_000,
      staticOverheadTokens: overhead,
      currentGoal: 'investigate',
      stepNumber: 12,
      isMidTurn: true,
      conversationId: 'conv-kv-stable',
    });
    expect(hookCalls).toBe(2);
    expect(step11.appliedOperations).toBeGreaterThan(firstPrune.appliedOperations);
    // Previously masked entries never un-mask, and newly-old step-2 / step-3 are now masked
    expect(findToolOutput(step11.messages, 'step-0')).toBe(findToolOutput(firstPrune.messages, 'step-0'));
    expect(findToolOutput(step11.messages, 'step-1')).toBe(findToolOutput(firstPrune.messages, 'step-1'));
    expect(findToolOutput(step11.messages, 'step-2')).toContain('[pruned tool_result: run_shell');
    expect(findToolOutput(step11.messages, 'step-3')).toContain('[pruned tool_result: run_shell');
  });

  it('respects the 55% ratio watermark on 100k windows and 200k absolute cap on 1M windows (no premature 64k pruning)', async () => {
    const service = new HistoryPruningProjectionService(createPinoLoggerMock() as any);
    const messages = buildMultiStepMessages(8, 5_000);
    const msgTokens = estimateModelMessagesTokens(messages);

    // 100k window at 50k (below 55%) -> no pruning
    const belowRatio = await service.pruneOutboundMessages({
      messages,
      contextWindow: 100_000,
      staticOverheadTokens: Math.max(0, 50_000 - msgTokens),
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-ratio',
    });
    expect(belowRatio.appliedOperations).toBe(0);

    // 100k window at 56k (above 55%) -> prunes
    const aboveRatio = await service.pruneOutboundMessages({
      messages,
      contextWindow: 100_000,
      staticOverheadTokens: Math.max(0, 56_000 - msgTokens),
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-ratio',
    });
    expect(aboveRatio.appliedOperations).toBeGreaterThan(0);

    // 1M window at 150k (formerly triggered at 64k!) -> must NOT prune below 200k cap
    const belowCap = await service.pruneOutboundMessages({
      messages,
      contextWindow: 1_000_000,
      staticOverheadTokens: Math.max(0, 150_000 - msgTokens),
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-200k-cap',
    });
    expect(belowCap.appliedOperations).toBe(0);

    // 1M window at 205k -> crosses 200k absolute cap and prunes
    const aboveCap = await service.pruneOutboundMessages({
      messages,
      contextWindow: 1_000_000,
      staticOverheadTokens: Math.max(0, 205_000 - msgTokens),
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-200k-cap',
    });
    expect(aboveCap.appliedOperations).toBeGreaterThan(0);
    expect(aboveCap.estimatedTokensAfter).toBeLessThan(aboveCap.estimatedTokensBefore);
  });

  it('invalidates stale frozenOps when message history shrinks after compaction', async () => {
    const service = new HistoryPruningProjectionService(createPinoLoggerMock() as any);
    const messages = buildMultiStepMessages(8, 5_000);
    const msgTokens = estimateModelMessagesTokens(messages);

    const first = await service.pruneOutboundMessages({
      messages,
      contextWindow: 1_000_000,
      staticOverheadTokens: Math.max(0, 205_000 - msgTokens),
      currentGoal: 'investigate',
      stepNumber: 8,
      isMidTurn: true,
      conversationId: 'conv-compact-reset',
    });
    expect(first.appliedOperations).toBeGreaterThan(0);

    // Simulated post-compaction restart with much shorter message array
    const compactedMessages: ModelMessage[] = [
      { role: 'user', content: 'Continue work' },
      {
        role: 'assistant',
        content: [{ type: 'reasoning', text: 'Fresh post-compaction thought' }],
      } as ModelMessage,
    ];
    const afterCompaction = await service.pruneOutboundMessages({
      messages: compactedMessages,
      contextWindow: 1_000_000,
      staticOverheadTokens: 5_000,
      currentGoal: 'continue',
      stepNumber: 1,
      isMidTurn: true,
      conversationId: 'conv-compact-reset',
    });
    expect(afterCompaction.appliedOperations).toBe(0);
    expect(afterCompaction.messages).toBe(compactedMessages);
  });
});
