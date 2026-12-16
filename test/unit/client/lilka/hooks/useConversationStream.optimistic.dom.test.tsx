import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

// A deferred promise for the active-run guard so the test can hold the network
// round-trip open and assert the optimistic bubble already rendered. Only the
// send-triggered guard call is deferred (via `deferGuard`); the hook's
// background poller and attach-active-run effect resolve immediately.
let resolveActiveGuard: ((value: unknown) => void) | null = null;
let deferGuard = false;
let startGenerationCalls = 0;
let continueGenerationCalls: any[] = [];
let deferStart = false;
let resolveStart: ((run: any) => void) | null = null;
let cancelCalls: any[] = [];
let cancelFailure: Error | null = null;
let resolveCancel: (() => void) | null = null;
let deferCancel = false;
let startedPrompts: string[] = [];
let recoverableUserDetail: any = null;
let replayPage: (input: any, signal?: AbortSignal) => Promise<any> = async () => {
  throw Error('replay not scripted');
};
let subscriptions: Array<{ onData: (part: unknown) => void; onComplete: () => void; unsubscribe: ReturnType<typeof mock> }> = [];
let activeRun: any = null;
let deferRecovery = false;
let resolveRecovery: ((value: unknown) => void) | null = null;
let persistedMessages: any[] = [];
let transcriptError: Error | null = null;
let terminalStatus = 'completed';
let terminalRunExtra: Record<string, unknown> = {};
let fetchTranscript = async (): Promise<unknown> => undefined;

function makeQueryResult<T>(data: T) {
  return {
    data,
    isLoading: false,
    isFetching: false,
    error: transcriptError,
    refetch: async () => ({ data }),
  };
}

const invalidateNoop = async () => undefined;
const utils = {
  goalRouter: { queryGoal: { invalidate: async () => undefined, reset: async () => undefined } },
  messageRouter: {
    queryLatestConversationGeneration: { invalidate: async () => undefined },
    queryConversationMessagesPage: { invalidate: async () => undefined, reset: async () => undefined },
    queryTaskMessagesPage: { reset: async () => undefined },
  },
  conversationRouter: {
    queryConversationById: {
      invalidate: invalidateNoop,
      fetch: () => fetchTranscript(),
    },
    queryConversations: { invalidate: invalidateNoop },
  },
};

mock.module('@/client/lilka/features/projects/sync/ProjectSyncOrchestrator', () => ({
  projectSyncOrchestrator: { markDirtyAndSchedule: () => undefined },
}));

mock.module('@/client/lilka/service', () => ({
  codingAgentsTrpc: { cloudTasks: { subscribeAgencyCloudTasks: { useSubscription: () => ({ data: null, error: null, status: 'idle' }) } } },
  codingAgentsTrpcClient: { cloudTasks: { subscribeAgencyCloudTasks: { subscribe: () => ({ unsubscribe() {} }) } } },
  apiTrpcClient: {},
  trpc: {
    useUtils: () => utils,
    messageRouter: {
      queryConversationMessagesPage: { useQuery: () => makeQueryResult({ messages: persistedMessages, nextCursor: null }) },
      queryTaskMessagesPage: { useQuery: () => makeQueryResult({ messages: [], nextCursor: null }) },
    },
    conversationRouter: {
      queryConversationById: {
        // No persisted messages: the transcript is empty until the optimistic bubble lands.
        useQuery: () =>
          makeQueryResult({
            id: 'conv-1',
            kind: 'agent',
            targetId: 'agent-1',
            projectId: null,
            messages: persistedMessages,
          }),
      },
    },
  },
  trpcClient: {
    messageRouter: {
      queryConversationGenerationReplayPage: { query: (input: any, options?: { signal?: AbortSignal }) => replayPage(input, options?.signal) },
      queryConversationMessagesPage: { query: async () => ({ messages: persistedMessages, nextCursor: null }) },
      queryConversationMessageDetail: {
        query: async () => {
          if (!recoverableUserDetail) throw new Error('fixture unavailable');
          return recoverableUserDetail;
        },
      },
      queryConversationMessageContentRange: {
        query: async () => {
          throw new Error('range not scripted');
        },
      },
      queryActiveConversationGeneration: {
        query: () => {
          if (deferRecovery)
            return new Promise((resolve) => {
              resolveRecovery = resolve;
            });
          if (!deferGuard) return Promise.resolve(activeRun);
          // Send-triggered call: never resolves until the test releases it.
          return new Promise((resolve) => {
            resolveActiveGuard = resolve;
          });
        },
      },
      queryLatestConversationGeneration: { query: async () => null },
      startConversationGeneration: {
        mutate: async (input: any) => {
          startedPrompts.push(input.userPrompt);
          startGenerationCalls += 1;
          if (deferStart)
            return new Promise((resolve) => {
              resolveStart = resolve;
            });
          return { runId: `run-${startGenerationCalls}`, startedAt: new Date().toISOString() };
        },
      },
      continueConversationGeneration: {
        mutate: async (input: any) => {
          continueGenerationCalls.push(input);
          startGenerationCalls += 1;
          return { runId: `continue-run-${startGenerationCalls}`, startedAt: new Date().toISOString() };
        },
      },
      cancelConversationGeneration: {
        mutate: async (input: any) => {
          cancelCalls.push(input);
          if (deferCancel)
            await new Promise<void>((resolve) => {
              resolveCancel = resolve;
            });
          if (cancelFailure) throw cancelFailure;
          return { cancelled: true };
        },
      },
      subscribeConversationGeneration: {
        subscribe: (_input: unknown, handlers: any) => {
          const unsubscribe = mock(() => undefined);
          subscriptions.push({ ...handlers, unsubscribe });
          return { unsubscribe };
        },
      },
      queryConversationGenerationRun: { query: async () => ({ status: terminalStatus, ...terminalRunExtra }) },
    },
  },
}));

let root: Root;
let container: HTMLDivElement;
let useConversationStream: typeof import('@/client/lilka/hooks/useConversationStream')['useConversationStream'];

beforeEach(() => {
  deferGuard = false;
  resolveActiveGuard = null;
  startGenerationCalls = 0;
  continueGenerationCalls = [];
  deferStart = false;
  resolveStart = null;
  cancelCalls = [];
  cancelFailure = null;
  deferCancel = false;
  resolveCancel = null;
  startedPrompts = [];
  recoverableUserDetail = null;
  replayPage = async () => {
    throw Error('replay not scripted');
  };
  subscriptions = [];
  activeRun = null;
  deferRecovery = false;
  resolveRecovery = null;
  persistedMessages = [];
  transcriptError = null;
  terminalStatus = 'completed';
  terminalRunExtra = {};
  fetchTranscript = async () => undefined;
  const browser = new Window();
  const requestFrame = (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 0) as unknown as number;
  const cancelFrame = (handle: number) => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
  (browser as unknown as { requestAnimationFrame: typeof requestFrame }).requestAnimationFrame = requestFrame;
  (browser as unknown as { cancelAnimationFrame: typeof cancelFrame }).cancelAnimationFrame = cancelFrame;
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Node: browser.Node,
    HTMLElement: browser.HTMLElement,
    Event: browser.Event,
    requestAnimationFrame: requestFrame,
    cancelAnimationFrame: cancelFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  if (!(globalThis.crypto as { randomUUID?: () => string })?.randomUUID) {
    Object.assign(globalThis, {
      crypto: {
        ...globalThis.crypto,
        randomUUID: () => `id-${Math.random().toString(16).slice(2)}`,
      },
    });
  }
  const { createRoot } = require('react-dom/client');
  ({ useConversationStream } = require('@/client/lilka/hooks/useConversationStream'));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('renders the optimistic user bubble synchronously, before the active-run network guard resolves', async () => {
  const React = require('react');
  let hookApi: ReturnType<typeof useConversationStream> | null = null;

  function Harness() {
    const api = useConversationStream({
      conversationId: 'conv-1',
      agentId: 'agent-1',
    });
    hookApi = api;
    return React.createElement(
      'ul',
      null,
      api.messages.map((message: any, index: number) => React.createElement('li', { key: index, 'data-role': message.role }, textOf(message))),
    );
  }

  await act(async () => root.render(React.createElement(Harness)));

  // No messages before send.
  expect(container.querySelectorAll('li')).toHaveLength(0);

  // Fire send but DO NOT resolve the active-run guard. The optimistic bubble
  // must appear from the synchronous setPendingUserMessage that precedes the
  // network round-trip.
  deferGuard = true;
  await act(async () => {
    void hookApi!.send('Olá mundo');
  });

  const items = [...container.querySelectorAll('li')];
  expect(items).toHaveLength(1);
  expect(items[0]?.getAttribute('data-role')).toBe('user');
  expect(items[0]?.textContent).toBe('Olá mundo');

  // Prove the bubble rendered WITHOUT the send-path guard having resolved:
  // startConversationGeneration only runs after the active-run guard settles,
  // so a bubble present while this is still 0 proves the optimistic render
  // precedes the network round-trip.
  expect(startGenerationCalls).toBe(0);
  expect(hookApi!.streaming?.progress?.phase).toBe('submitting');
  expect(hookApi!.isGenerating).toBe(true);

  // The hook's public `messages` also includes the pending bubble immediately,
  // independent of any query refetch.
  expect((hookApi!.messages.at(-1) as any)?.role).toBe('user');

  // Release the deferred guard so the send() promise can settle for teardown.
  await act(async () => {
    deferGuard = false;
    resolveActiveGuard?.(null);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  // The optimistic bubble is not duplicated once send proceeds.
  expect(container.querySelectorAll('li[data-role="user"]')).toHaveLength(1);
  expect(hookApi!.streaming?.progress?.phase).toBe('preparing');
  expect(hookApi!.streaming?.text).toBe('');
  await act(async () => {
    subscriptions.at(-1)!.onData({ type: 'text-delta', text: 'Actual provider response' });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(hookApi!.streaming?.progress?.phase).toBe('generating');
  expect(hookApi!.streaming?.text).toBe('Actual provider response');
});

function textOf(message: any): string {
  if (typeof message.content === 'string') return message.content;
  return message.content
    .map((part: any) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim();
}

it('ignores events and delayed recovery from a settled subscription after the next send', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('pwd');
  });
  const old = subscriptions[0]!;
  await act(async () => {
    old.onData({ type: 'tool-call', toolCallId: 'pwd', toolName: 'shell_print_work_directory', input: {} });
    await new Promise((r) => setTimeout(r, 10));
  });
  deferRecovery = true;
  await act(async () => {
    old.onData({ type: 'finish' });
    old.onComplete();
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(api!.streaming).toBeNull();
  deferRecovery = false;
  await act(async () => {
    await api!.send('next');
  });
  const next = subscriptions[1]!;
  await act(async () => {
    next.onData({ type: 'text-delta', text: 'new answer' });
    await new Promise((r) => setTimeout(r, 10));
  });
  await act(async () => {
    old.onData({ type: 'tool-call', toolCallId: 'ghost', toolName: 'Running: pwd', input: {} });
    resolveRecovery?.(null);
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(api!.streaming?.text).toBe('new answer');
  expect(api!.streaming?.toolCalls).toHaveLength(0);
  expect(next.unsubscribe).not.toHaveBeenCalled();
  expect(old.unsubscribe).toHaveBeenCalled();
});

it('detaches hidden presentation without cancelling the run and reconciles its durable completion on return', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness({ active }: { active: boolean }) {
    api = useConversationStream({ conversationId: 'conv-1', surfaceActive: active });
    return null;
  }
  activeRun = { runId: 'attached', conversationId: 'conv-1', status: 'running' };
  await act(async () => root.render(React.createElement(Harness, { active: true })));
  const attached = subscriptions[0]!;
  await act(async () => {
    attached.onData({ type: 'tool-call', toolCallId: 'pwd', toolName: 'pwd', input: {} });
    await new Promise((r) => setTimeout(r, 10));
  });
  await act(async () => root.render(React.createElement(Harness, { active: false })));
  activeRun = null;
  await act(async () => {
    attached.onComplete();
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(api!.streaming).toBeNull();
  expect(attached.unsubscribe).toHaveBeenCalled();
  expect(api!.isGenerating).toBe(true); // Last confirmed server status; a detached callback is no longer authoritative.
  await act(async () => root.render(React.createElement(Harness, { active: true })));
  expect(api!.streaming).toBeNull();
  expect(api!.isGenerating).toBe(false);
  expect(subscriptions).toHaveLength(1);
});

it('keeps the complete answer visible across slow or failed transcript hydration without retaining generation activity', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return React.createElement(
      'div',
      { 'data-answer': true },
      api.messages
        .filter((message) => message.role === 'assistant')
        .map(textOf)
        .join(''),
      api.streaming?.text ?? '',
    );
  }
  let rejectFetch!: (error: Error) => void;
  fetchTranscript = () =>
    new Promise((_resolve, reject) => {
      rejectFetch = reject;
    });
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('pwd');
  });
  const stream = subscriptions[0]!;
  await act(async () => {
    // Complete before the last scheduled animation frame has painted.
    stream.onData({ type: 'tool-call', toolCallId: 'pwd', toolName: 'shell_print_work_directory', input: {} });
    stream.onData({ type: 'tool-result', toolCallId: 'pwd', toolName: 'shell_print_work_directory', output: 'workspace' });
    stream.onData({ type: 'text-delta', text: 'Complete answer' });
    stream.onComplete();
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(container.textContent).toBe('Complete answer');
  expect(api!.isGenerating).toBe(false);
  expect(api!.streaming).toBeNull();
  expect(api!.messages.find((message) => message.role === 'assistant')?.streamParts?.some((part) => part.type === 'tool-result')).toBe(true);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 900));
  });
  expect(container.textContent).toBe('Complete answer');
  await act(async () => {
    rejectFetch(new Error('network unavailable'));
    await Promise.resolve();
  });
  expect(container.textContent).toBe('Complete answer');
  // A new send also keeps the finished answer until the observer catches up.
  await act(async () => {
    await api!.send('next');
  });
  expect(container.textContent).toBe('Complete answer');
  persistedMessages = [
    { id: 'persisted-answer', role: 'assistant', generationRunId: 'run-1', lifecycleStatus: 'completed', content: 'Complete answer', createdAt: new Date() },
  ];
  await act(async () => root.render(React.createElement(Harness)));
  expect(container.textContent).toBe('Complete answer');
  expect(api!.messages.filter((message) => message.generationRunId === 'run-1')).toHaveLength(1);
  expect(api!.messages.find((message) => message.generationRunId === 'run-1')?.id).toBe('persisted-answer');
});

for (const status of ['cancelled', 'error']) {
  it(`preserves the durable ${status} outcome when retaining a partial answer`, async () => {
    const React = require('react');
    let api: ReturnType<typeof useConversationStream>;
    function Harness() {
      api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
      return null;
    }
    await act(async () => root.render(React.createElement(Harness)));
    await act(async () => {
      await api!.send('test');
    });
    terminalStatus = status;
    await act(async () => {
      subscriptions[0]!.onData({ type: 'text-delta', text: 'partial answer' });
      subscriptions[0]!.onComplete();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(api!.isGenerating).toBe(false);
    expect(api!.messages.find((message) => message.role === 'assistant')?.lifecycleStatus).toBe(status === 'error' ? 'failed' : 'cancelled');
  });
}

it('surfaces transcript query failure instead of presenting an empty successful chat', async () => {
  transcriptError = new Error('Could not load conversation history');
  const React = await import('react');
  let api: ReturnType<typeof useConversationStream> | null = null;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return React.createElement('div', { role: 'alert' }, api.error?.message);
  }
  await act(async () => root.render(React.createElement(Harness)));
  expect(container.textContent).toBe('Could not load conversation history');
  expect(api!.messages).toEqual([]);
});

it('real hook does not reparse finished tool outputs on text-only flushes and invalidates changed outputs', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('fixture');
  });
  const subscription = subscriptions[0]!;
  const output = JSON.stringify({ exitCode: 0, output: 'fixture'.repeat(1000) });
  const originalParse = JSON.parse;
  let oldReads = 0;
  JSON.parse = ((value: any, ...args: any[]) => {
    if (value === output) oldReads++;
    return originalParse(value, ...args);
  }) as typeof JSON.parse;
  try {
    await act(async () => {
      subscription.onData({ type: 'tool-call', toolCallId: 'tool1', toolName: 'fixture', input: {} });
      subscription.onData({ type: 'tool-result', toolCallId: 'tool1', toolName: 'fixture', output });
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(oldReads).toBeGreaterThan(0);
    oldReads = 0;
    for (let frame = 0; frame < 3; frame++)
      await act(async () => {
        for (let i = 0; i < 100; i++) subscription.onData({ type: 'text-delta', text: 'x' });
        await new Promise((r) => setTimeout(r, 10));
      });
    expect(oldReads).toBe(0);
    expect(api!.streaming?.text).toBe('x'.repeat(300));
    expect(api!.streaming?.toolCalls[0]?.status).toBe('done');
    await act(async () => {
      subscription.onData({ type: 'tool-result', toolCallId: 'tool1', toolName: 'fixture', output: { exitCode: 1, output: 'fixture failed' } });
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(api!.streaming?.toolCalls[0]?.status).toBe('error');
    expect(api!.streaming?.toolCalls[0]?.errorMessage).toBe('fixture failed');
  } finally {
    JSON.parse = originalParse;
  }
});

it('SC17/SC38 actual hook reconciles provisional text with a larger committed replay without duplicating its prefix', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('synthetic source handover');
  });
  const attached = subscriptions.at(-1)!;
  await act(async () => {
    attached.onData({ type: 'text-delta', text: 'A', journalSource: { streamKey: 'fixture-model', sourceStart: 0, sourceEnd: 1, textStart: 0, textEnd: 1 } });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(api!.streaming?.text).toBe('A');
  await act(async () => {
    attached.onData({ type: 'text-delta', text: 'AB', journalSource: { streamKey: 'fixture-model', sourceStart: 0, sourceEnd: 2, textStart: 0, textEnd: 2 } });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(api!.streaming?.text).toBe('AB');
  await act(async () => {
    attached.onData({ type: 'text-delta', text: 'AB', journalSource: { streamKey: 'fixture-model', sourceStart: 0, sourceEnd: 2, textStart: 0, textEnd: 2 } });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(api!.streaming?.text).toBe('AB');
});

for (const protocol of ['model', 'acp'])
  it(`SC17/SC38 ${protocol} long preview bounds all live forms, keeps pending action and hands over exactly once to durable identity`, async () => {
    const React = require('react');
    let api: ReturnType<typeof useConversationStream>;
    function Harness() {
      api = useConversationStream({ conversationId: 'conv-1' });
      return null;
    }
    await act(async () => root.render(React.createElement(Harness)));
    await act(async () => {
      await api!.send(`synthetic ${protocol} long run`);
    });
    const attached = subscriptions.at(-1)!;
    await act(async () => {
      for (let n = 0; n < 1000; n++) {
        attached.onData({ type: 'text-delta', text: `paragraph-${n} 😀\n` });
        if (n === 100) attached.onData({ type: 'tool-result', toolCallId: 'giant-tool', toolName: 'fixtureTool', output: { text: 'x'.repeat(1024 * 1024) } });
        if (n < 40) attached.onData({ type: 'subagent-start', subagentId: `child-${n}`, agentName: 'fixture' });
        attached.onData({ type: 'subagent-text-delta', subagentId: `child-${n % 40}`, text: 'synthetic child text' });
      }
      attached.onData({
        type: 'acp-user-prompt',
        requestId: 'pending-fixture',
        method: 'cursor/ask_question',
        questions: [{ id: 'question-fixture', question: 'Keep this action?', options: [{ label: 'Yes', value: 'yes' }] }],
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(api!.streaming?.text).toContain('preview');
    expect(api!.streaming?.toolCalls).toHaveLength(0);
    expect(api!.streaming?.subagents).toHaveLength(0);
    expect(api!.streaming?.acpUserPrompt).toMatchObject({ requestId: 'pending-fixture', status: 'pending' });
    expect(api!.streaming?.acpUserPrompt?.questions).toHaveLength(1);
    expect(new TextEncoder().encode(JSON.stringify(api!.streaming)).length).toBeLessThan(16 * 1024);
    await act(async () => {
      attached.onComplete();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(api!.streaming).toBeNull();
    expect(api!.isGenerating).toBe(false);
    persistedMessages = [
      {
        id: 'durable-fixture',
        generationRunId: 'run-1',
        role: 'assistant',
        content: 'CANONICAL_COMPLETE',
        lifecycleStatus: 'completed',
        createdAt: new Date(),
        streamParts: [],
      },
    ];
    await act(async () => root.render(React.createElement(Harness)));
    expect(api!.messages.filter((message) => message.role === 'assistant')).toHaveLength(1);
    expect(api!.messages.find((message) => message.role === 'assistant')?.id).toBe('durable-fixture');
    expect(api!.messages.find((message) => message.role === 'assistant')?.content).toBe('CANONICAL_COMPLETE');
  });

it('resend recovers original projected user content instead of sending the page-budget placeholder', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  persistedMessages = [
    {
      id: 'user-original',
      role: 'user',
      content: 'Conteúdo disponível nos detalhes da mensagem.',
      createdAt: new Date(),
      presentation: { detailAvailable: true, originalBytes: 8192, reason: 'page-budget' },
    },
  ];
  recoverableUserDetail = { ...persistedMessages[0], presentation: undefined, content: 'CANONICAL_USER_PROMPT' };
  activeRun = { runId: 'existing-run', conversationId: 'conv-1', status: 'running', startedAt: new Date().toISOString() };
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    subscriptions.at(-1)!.onData({ type: 'generation-interrupted', code: 'USER_STOPPED', canResend: true });
  });
  activeRun = null;
  expect(api!.resend).not.toBeNull();
  await act(async () => {
    void api!.resend!();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(startGenerationCalls).toBe(0);
  expect(api!.queuedCount).toBe(1);
  await act(async () => {
    subscriptions.at(-1)!.onComplete();
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  expect(startedPrompts.at(-1)).toBe('CANONICAL_USER_PROMPT');
  expect(startedPrompts).not.toContain('Conteúdo disponível nos detalhes da mensagem.');
});

it('rejects oversized queued requests before storing or sending them', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await expect(api!.queue('x'.repeat(100001))).rejects.toThrow();
  });
  expect(startGenerationCalls).toBe(0);
});

it('restores a restart interruption without hidden generation and resends only on explicit action', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('fixture original uncertain effect');
  });
  expect(startGenerationCalls).toBe(1);
  await act(async () => {
    subscriptions[0]!.onData({ type: 'generation-interrupted', code: 'runtime_restart', message: 'fixture runtime restarted', canResend: true });
    subscriptions[0]!.onData({ type: 'error', error: 'fixture runtime restarted' });
    subscriptions[0]!.onComplete();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  });
  expect(startGenerationCalls).toBe(1);
  expect(api!.resend).not.toBeNull();
  await act(async () => {
    await api!.resend!();
  });
  expect(startGenerationCalls).toBe(2);
  expect(startedPrompts).toEqual(['fixture original uncertain effect', 'fixture original uncertain effect']);
});

it('A03 actual hook replays durable pages after ring gap, ignores out-of-order live narrative and keeps newer ACP controls', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>, release!: (value: any) => void;
  const calls: any[] = [];
  let requests = 0,
    phase = 0;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  const payload = (text: string, start: number, end: number) => ({
    type: 'text-delta',
    text,
    journalSource: { streamKey: 'model-gap', sourceStart: start, sourceEnd: end, textStart: start, textEnd: end },
  });
  replayPage = async (input) => {
    calls.push(input);
    requests++;
    if (requests === 1)
      return new Promise((resolve) => {
        release = resolve;
      });
    if (phase === 1) {
      phase = 2;
      return {
        events: [{ payload: payload('C', 2, 3), cursor: { executionId: 'trace', sequence: 1, partIndex: 1 } }],
        terminal: false,
        status: 'completed',
        liveFromEventIndex: 100,
        snapshotEventIndex: 103,
        pendingPrompts: [],
      };
    }
    return {
      events: [],
      terminal: phase === 3,
      status: phase === 3 ? 'completed' : 'running',
      liveFromEventIndex: 100,
      snapshotEventIndex: phase === 3 ? 105 : 101,
      pendingPrompts: [],
    };
  };
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    void api!.send('gap fixture');
  });
  const live = subscriptions.at(-1)!;
  await act(async () => {
    live.onData({ ...payload('A', 0, 1), eventIndex: 0 });
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(api!.streaming?.text).toBe('A');
  await act(async () => {
    live.onData({
      type: 'stream-resync-required',
      baseEventIndex: 100,
      nextEventIndex: 101,
      eventIndex: 99,
      pendingPrompts: [{ requestId: 'snapshot-pending', questions: [{ id: 'q', prompt: 'Snapshot question', options: [], allowMultiple: false }] }],
    });
  });
  await act(async () => {
    live.onData({ type: 'acp-user-prompt-resolved', requestId: 'old-pending', eventIndex: 100 });
  });
  expect(api!.streaming?.acpUserPrompt?.requestId).toBe('snapshot-pending');
  await act(async () => {
    live.onData({ ...payload('C', 2, 3), eventIndex: 101 });
    live.onData({
      type: 'acp-user-prompt',
      requestId: 'new-pending',
      questions: [{ id: 'q', prompt: 'Choose', options: [], allowMultiple: false }],
      eventIndex: 102,
      journalSource: { streamKey: 'model-gap', sourceStart: 50, sourceEnd: 51 },
    });
    release({
      events: [{ payload: payload('AB', 0, 2), cursor: { executionId: 'trace', sequence: 1, partIndex: 0 } }],
      terminal: false,
      status: 'running',
      liveFromEventIndex: 100,
      snapshotEventIndex: 102,
      pendingPrompts: [],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(api!.streaming?.text).toBe('AB');
  expect(api!.streaming?.recoveringFromJournal).toBe(true);
  expect(api!.streaming?.acpUserPrompt?.requestId).toBe('new-pending');
  expect(calls[1]).toMatchObject({ executionId: 'trace', afterSequence: 1, afterPartIndex: 0 });
  expect(startGenerationCalls).toBe(1);
  phase = 1;
  await act(async () => {
    live.onData({ type: 'finish', eventIndex: 103 });
    live.onComplete();
    await new Promise((resolve) => setTimeout(resolve, 550));
  });
  expect(api!.streaming?.text).toBe('ABC');
  expect(api!.isGenerating).toBe(true);
  persistedMessages = [
    { id: 'canonical-gap-answer', generationRunId: 'run-1', role: 'assistant', content: 'ABC', lifecycleStatus: 'completed', createdAt: new Date() },
  ];
  phase = 3;
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 550));
  });
  expect(api!.isGenerating).toBe(false);
  expect(api!.streaming).toBeNull();
  expect(api!.messages.filter((message) => message.role === 'assistant')).toHaveLength(1);
  expect(api!.messages.find((message) => message.role === 'assistant')?.id).toBe('canonical-gap-answer');
});

it('A03 actual hook passes AbortSignal to tRPC replay and aborts pending RPC when hidden', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>, captured: AbortSignal | undefined;
  function Harness({ active = true }: { active?: boolean }) {
    api = useConversationStream({ conversationId: 'conv-1', surfaceActive: active });
    return null;
  }
  replayPage = async (_input, signal) => {
    captured = signal;
    return await new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }));
  };
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    void api!.send('abort replay fixture');
  });
  await act(async () => {
    subscriptions.at(-1)!.onData({ type: 'stream-resync-required', baseEventIndex: 100, nextEventIndex: 100, eventIndex: 99, pendingPrompts: [] });
  });
  expect(captured?.aborted).toBe(false);
  await act(async () => root.render(React.createElement(Harness, { active: false })));
  expect(captured?.aborted).toBe(true);
  expect(api!.streaming).toBeNull();
  expect(startGenerationCalls).toBe(1);
});

it('A03 closed terminal replay settles from scoped canonical checkpoint metadata without an assistant', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  terminalRunExtra = { executorKind: 'closed', runId: 'run-1', conversationId: 'conv-1' };
  replayPage = async () => ({ events: [], terminal: true, status: 'completed', liveFromEventIndex: 100, snapshotEventIndex: 100, pendingPrompts: [] });
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    void api!.send('closed gap fixture');
  });
  await act(async () => {
    subscriptions.at(-1)!.onData({ type: 'stream-resync-required', baseEventIndex: 100, nextEventIndex: 100, eventIndex: 99, pendingPrompts: [] });
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(api!.isGenerating).toBe(false);
  expect(api!.streaming).toBeNull();
  expect(api!.messages.filter((message) => message.role === 'assistant')).toHaveLength(0);
  expect(startGenerationCalls).toBe(1);
});
it('A03 closed replay refuses a terminal checkpoint belonging to another conversation', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1' });
    return null;
  }
  terminalRunExtra = { executorKind: 'closed', runId: 'run-1', conversationId: 'foreign-conversation' };
  replayPage = async () => ({ events: [], terminal: true, status: 'completed', liveFromEventIndex: 100, snapshotEventIndex: 100, pendingPrompts: [] });
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    void api!.send('foreign closed gap fixture');
  });
  await act(async () => {
    subscriptions.at(-1)!.onData({ type: 'stream-resync-required', baseEventIndex: 100, nextEventIndex: 100, eventIndex: 99, pendingPrompts: [] });
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(api!.isGenerating).toBe(true);
  expect(api!.streaming?.recoveringFromJournal).toBe(true);
  expect(api!.error?.message).toContain('CANONICAL_MESSAGE_MISSING');
  expect(startGenerationCalls).toBe(1);
});

it('fences a cancelled active-run guard before any start mutation even when its response arrives late', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  deferGuard = true;
  let send: Promise<void>;
  await act(async () => {
    send = api!.send('cancel before guard');
  });
  const guard = resolveActiveGuard;
  await act(async () => {
    expect(await api!.cancel()).toBe(true);
  });
  expect(api!.streaming).toBeNull();
  expect(startGenerationCalls).toBe(0);
  await act(async () => {
    deferGuard = false;
    guard?.(null);
    await send!;
  });
  expect(startGenerationCalls).toBe(0);
  expect(subscriptions).toHaveLength(0);
  expect(cancelCalls).toHaveLength(0);
});
it('keeps stopping visible until late ACK exact-ID cancellation settles without subscribing the cancelled run', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  deferStart = true;
  deferCancel = true;
  await act(async () => {
    void api!.send('cancel during ACK');
  });
  expect(startGenerationCalls).toBe(1);
  let cancelled: Promise<boolean>;
  await act(async () => {
    cancelled = api!.cancel();
  });
  expect(api!.streaming?.progress?.phase).toBe('cancelling');
  expect(api!.isGenerating).toBe(true);
  await act(async () => {
    resolveStart?.({ runId: 'late-ack-exact', startedAt: new Date().toISOString() });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(cancelCalls).toEqual([{ runId: 'late-ack-exact' }]);
  expect(subscriptions).toHaveLength(0);
  expect(api!.streaming?.progress?.phase).toBe('cancelling');
  await act(async () => {
    resolveCancel?.();
    expect(await cancelled!).toBe(true);
  });
  expect(api!.streaming).toBeNull();
  expect(api!.messages.filter((m) => m.role === 'assistant')).toHaveLength(0);
});
it('keeps a failed late-ACK cancellation visible and attaches the exact run for normal Stop retry', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  deferStart = true;
  cancelFailure = Error('cancel transport denied');
  await act(async () => {
    void api!.send('failed cancel ACK');
  });
  let cancelled: Promise<boolean>;
  await act(async () => {
    cancelled = api!.cancel();
    resolveStart?.({ runId: 'late-visible', startedAt: new Date().toISOString() });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(await cancelled!).toBe(false);
  expect(api!.error?.message).toContain('cancel transport denied');
  expect(api!.isGenerating).toBe(true);
  expect(subscriptions).toHaveLength(1);
  expect(api!.streaming?.runId).toBe('late-visible');
  expect(cancelCalls).toEqual([{ runId: 'late-visible' }]);
});

it('does not drain a real queued message while the first start ACK has not settled', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  deferStart = true;
  await act(async () => {
    void api!.send('first ACK held');
  });
  await act(async () => {
    await api!.queue('second must wait');
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  expect(startedPrompts).toEqual(['first ACK held']);
  expect(api!.queuedCount).toBe(1);
  let cancelled: Promise<boolean>;
  await act(async () => {
    cancelled = api!.cancel();
  });
  await act(async () => {
    resolveStart?.({ runId: 'held-queue-run', startedAt: new Date().toISOString() });
    expect(await cancelled!).toBe(true);
  });
  expect(cancelCalls).toEqual([{ runId: 'held-queue-run' }]);
});
it('bounds the Stop caller deadline without cancelling late ownership or inventing success', async () => {
  const { waitForPendingStartCancellation } = await import('@/client/lilka/utils/pending-start-cancellation');
  let resolve!: (value: boolean) => void;
  const completion = new Promise<boolean>((done) => {
    resolve = done;
  });
  const timeout = mock(() => {});
  expect(await waitForPendingStartCancellation(completion, timeout, 5)).toBe(false);
  expect(timeout).toHaveBeenCalledTimes(1);
  resolve(true);
  expect(await completion).toBe(true);
  expect(timeout).toHaveBeenCalledTimes(1);
  const noTimeout = mock(() => {});
  expect(await waitForPendingStartCancellation(Promise.resolve(false), noTimeout, 5)).toBe(false);
  await new Promise((done) => setTimeout(done, 10));
  expect(noTimeout).not.toHaveBeenCalled();
});

it('does not attach an old ACK after route A→B→A replaced its local owner', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness({ id }: { id: string }) {
    api = useConversationStream({ conversationId: id, agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness, { id: 'conv-1' })));
  deferStart = true;
  await act(async () => {
    void api!.send('old A request');
  });
  const oldAck = resolveStart;
  await act(async () => root.render(React.createElement(Harness, { id: 'conv-B' })));
  await act(async () => root.render(React.createElement(Harness, { id: 'conv-1' })));
  await act(async () => {
    void api!.send('new A request');
  });
  const newAck = resolveStart;
  await act(async () => {
    newAck?.({ runId: 'new-A', startedAt: new Date().toISOString() });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(subscriptions).toHaveLength(1);
  const current = subscriptions[0];
  await act(async () => {
    oldAck?.({ runId: 'retired-A', startedAt: new Date().toISOString() });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(subscriptions).toHaveLength(1);
  expect(current.unsubscribe).not.toHaveBeenCalled();
  expect(api!.streaming?.runId).toBe('new-A');
});

it('does not dispatch the old queued prompt through a new conversation after its guard query resolves', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness({ id }: { id: string }) {
    api = useConversationStream({ conversationId: id, agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness, { id: 'conv-1' })));
  deferGuard = true;
  await act(async () => {
    await api!.queue('old queued prompt');
  });
  const oldGuard = resolveActiveGuard;
  deferGuard = false;
  await act(async () => root.render(React.createElement(Harness, { id: 'conv-B' })));
  await act(async () => {
    oldGuard?.(null);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  expect(startedPrompts).toEqual([]);
  expect(subscriptions).toHaveLength(0);
});

it('exposes canContinue after a stopped generation and resumes via continueConversationGeneration without adding a user bubble', async () => {
  const React = require('react');
  persistedMessages = [
    { id: '019b96d2-8488-7c5f-9a91-7e39bb11d953', role: 'user', content: [{ type: 'text', text: 'Write tests' }], createdAt: new Date() },
    {
      id: '019b96d2-8488-7c5f-9a91-7e39bb11d954',
      role: 'assistant',
      content: 'Partial work',
      lifecycleStatus: 'cancelled',
      createdAt: new Date(),
    },
  ];
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  expect(api!.canContinue).toBe(true);

  await act(async () => {
    await api!.continueGeneration();
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });

  expect(continueGenerationCalls).toHaveLength(1);
  expect(continueGenerationCalls[0]).toMatchObject({ conversationId: 'conv-1', agentId: 'agent-1' });
  expect(startedPrompts).toEqual([]);
  expect(api!.messages.filter((m) => m.role === 'user')).toHaveLength(1);
  expect(api!.isGenerating).toBe(true);
  expect(api!.canContinue).toBe(false);
});

it('delivers 40 KB acp-commands and renders normal wire-enveloped text-deltas live without triggering preview display limit', async () => {
  const React = require('react');
  let api: ReturnType<typeof useConversationStream>;
  function Harness() {
    api = useConversationStream({ conversationId: 'conv-1', agentId: 'agent-1' });
    return null;
  }
  await act(async () => root.render(React.createElement(Harness)));
  await act(async () => {
    await api!.send('run slash command check');
  });
  const attached = subscriptions.at(-1)!;
  const commands = Array.from({ length: 200 }, (_, index) => ({
    name: `skill-${index}`,
    description: `Slash command description payload ${'c'.repeat(170)} #${index}`,
    inputHint: '<args>',
  }));
  expect(Buffer.byteLength(JSON.stringify(commands))).toBeGreaterThan(40_000);

  const chunks = Array.from({ length: 300 }, (_, index) => `word${index} `);
  const expectedText = chunks.join('');

  await act(async () => {
    attached.onData({
      type: 'acp-commands',
      commands,
      occurredAt: '2026-12-16T15:00:00.000Z',
      eventIndex: -1,
    });
    let offset = 0;
    for (let index = 0; index < chunks.length; index++) {
      const text = chunks[index]!;
      attached.onData({
        type: 'text-delta',
        text,
        occurredAt: '2026-12-16T15:00:01.000Z',
        eventIndex: index,
        journalSource: {
          streamKey: 'model-call-acp-budget',
          sourceStart: index,
          sourceEnd: index + 1,
          textStart: offset,
          textEnd: offset + text.length,
        },
      });
      offset += text.length;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(api!.availableAcpCommands).toHaveLength(200);
  expect(api!.availableAcpCommands[0]?.name).toBe('skill-0');
  expect(api!.streaming?.text).toBe(expectedText);
  expect(api!.streaming?.text).not.toContain('preview reached its display limit');
});
