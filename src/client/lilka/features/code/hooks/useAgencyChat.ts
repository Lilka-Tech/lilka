import { useCallback, useEffect, useRef, useState } from 'react';
import { appendLiveProgressLine, type LiveProgressLine, toLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { type StreamTrackingState, useStreamEventHandler } from '@/client/lilka/hooks/useStreamEventHandler';
import { trpc } from '@/client/lilka/service';
import type { ChatMessageWithChunks } from '@/client/lilka/types';
import { executeStream, type StreamController, type StreamEvent } from '@/client/lilka/utils/stream';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { EntitySelection } from '../types';

const CODE_CHAT_STORAGE_KEY = 'lilka:code:chat';
const DISABLED_TASK_ID = '00000000-0000-0000-0000-000000000000';

type AgencyStepsSource = {
  steps?: Array<{ id: string; name: string; order?: number; agent?: { id: string; name: string } | null }>;
};

interface StoredCodeChatState {
  selection: EntitySelection | null;
  messages: Array<Omit<ChatMessageWithChunks, 'timestamp' | 'subagents' | 'parts'> & { timestamp?: string }>;
}

function readStoredCodeChatState(): StoredCodeChatState {
  try {
    const raw = localStorage.getItem(CODE_CHAT_STORAGE_KEY);
    if (!raw) return { selection: null, messages: [] };
    const parsed = JSON.parse(raw) as StoredCodeChatState;
    return {
      selection: parsed.selection ?? null,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { selection: null, messages: [] };
  }
}

function restoreStoredMessages(messages: StoredCodeChatState['messages']): ChatMessageWithChunks[] {
  return messages.map((message) => ({
    ...message,
    timestamp: message.timestamp ? new Date(message.timestamp) : undefined,
  }));
}

function writeStoredCodeChatState(selection: EntitySelection | null, messages: ChatMessageWithChunks[]): void {
  try {
    const payload: StoredCodeChatState = {
      selection,
      messages: messages.slice(-60).map(({ timestamp, subagents: _subagents, parts: _parts, ...message }) => ({
        ...message,
        timestamp: timestamp?.toISOString(),
      })),
    };
    localStorage.setItem(CODE_CHAT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore storage failures */
  }
}

function formatErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('Failed to fetch') || msg.includes('Network error')) {
    return 'Connection error. Check if the server is running.';
  }
  if (msg.includes('Agent model not found') || msg.includes('model not found')) {
    return 'This agent has no model configured. Edit the agent and select a model.';
  }
  if (msg.includes('timeout') || msg.includes('Timeout') || msg.includes('ETIMEDOUT')) {
    return 'Request timed out. Try again.';
  }
  return msg;
}

function buildMessageFromState(s: StreamTrackingState, prevTimestamp: Date | undefined): ChatMessageWithChunks {
  return {
    role: 'assistant',
    content: s.fullResponse,
    timestamp: prevTimestamp ?? new Date(),
    reasoning: s.reasoning || undefined,
    isReasoning: s.isReasoning,
    toolCalls: s.toolCallsList.length > 0 ? [...s.toolCallsList] : undefined,
    subagents: s.subagentsMap.size > 0 ? new Map(s.subagentsMap) : undefined,
    parts: [...s.parts],
  };
}

interface AgencyStepContext {
  stepKey: string;
  agentName: string;
  agentInput: string;
}

type CodeAgencyTask = Omit<TaskResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: Date | string;
  updatedAt?: Date | string;
};

export interface AgencyProgressStep {
  id: string;
  name: string;
  status: 'queued' | 'run' | 'done' | 'error';
  attempt?: number;
  maxRetries?: number;
  passed?: boolean;
  feedback?: string;
}

export function useAgencyChat() {
  const storedState = useRef<StoredCodeChatState | null>(null);
  if (!storedState.current) storedState.current = readStoredCodeChatState();

  const [messages, setMessages] = useState<ChatMessageWithChunks[]>(() => restoreStoredMessages(storedState.current?.messages ?? []));
  const [isStreaming, setIsStreaming] = useState(false);
  const [selection, setSelection] = useState<EntitySelection | null>(() => storedState.current?.selection ?? null);
  const [progressSteps, setProgressSteps] = useState<AgencyProgressStep[]>([]);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeAgencyTask, setActiveAgencyTask] = useState<CodeAgencyTask | null>(null);
  const [liveProgressLines, setLiveProgressLines] = useState<LiveProgressLine[]>([]);
  const [pendingStartTaskId, setPendingStartTaskId] = useState<string | null>(null);
  const selectionKey = selection ? `${selection.type}:${selection.id}` : null;
  const taskIdRef = useRef<string | null>(null);
  const currentTaskIdRef = useRef<string | null>(null);
  const stepContextRef = useRef<AgencyStepContext | null>(null);
  const cancelledRef = useRef(false);

  const createTask = trpc.tasksRouter.createTask.useMutation();
  const startTask = trpc.tasksRouter.startTask.useMutation();
  const cancelTask = trpc.tasksRouter.cancelTask.useMutation();
  const streamControllerRef = useRef<StreamController | null>(null);

  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: selection?.id ?? '' },
    {
      enabled: selection?.type === 'agency' && !!selection?.id,
    },
  );
  const activeTaskQuery = trpc.tasksRouter.queryTaskById.useQuery(
    { id: activeTaskId ?? DISABLED_TASK_ID },
    {
      enabled: !!activeTaskId,
    },
  );
  const activeTaskTimelineQuery = trpc.tasksRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: activeTaskId ?? DISABLED_TASK_ID },
    {
      enabled: !!activeTaskId && selection?.type === 'agency',
    },
  );

  useEffect(() => {
    writeStoredCodeChatState(selection, messages);
  }, [messages, selection]);

  useEffect(() => {
    if (activeTaskQuery.data) setActiveAgencyTask(activeTaskQuery.data);
  }, [activeTaskQuery.data]);

  useEffect(() => {
    const timeline = activeTaskTimelineQuery.data;
    if (!timeline) return;
    setActiveAgencyTask(timeline.task);
    const eventLines = (timeline.events ?? [])
      .map((event) => toLiveProgressLine(event as unknown as Record<string, unknown>))
      .filter((line): line is LiveProgressLine => Boolean(line));
    const messageLines = timeline.messages.flatMap((message) =>
      (message.streamParts ?? [])
        .map((part) => toLiveProgressLine({ ...part, taskId: timeline.task.id, stepId: message.stepId ?? undefined }))
        .filter((line): line is LiveProgressLine => Boolean(line)),
    );
    setLiveProgressLines(eventLines.length > 0 ? eventLines : messageLines);
  }, [activeTaskTimelineQuery.data]);

  useEffect(() => {
    if (isStreaming) return;
    if (selection?.type !== 'agency') {
      setProgressSteps([]);
      return;
    }
    setProgressSteps(buildProgressStepsFromAgency(agencyQuery.data as AgencyStepsSource | null | undefined));
  }, [agencyQuery.data, isStreaming, selection?.type]);

  const updateAssistantMessage = useCallback((s: StreamTrackingState) => {
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      const stepCtx = stepContextRef.current;

      if (stepCtx) {
        if (lastMsg?.role === 'assistant' && !lastMsg.isError && lastMsg.stepKey === stepCtx.stepKey) {
          const msgData = buildMessageFromState(s, lastMsg.timestamp);
          return [...prev.slice(0, -1), { ...msgData, agentName: stepCtx.agentName, agentInput: stepCtx.agentInput, stepKey: stepCtx.stepKey }];
        }
        return prev;
      }

      const prevTimestamp = lastMsg?.role === 'assistant' && !lastMsg.isError ? lastMsg.timestamp : undefined;
      const msgData = buildMessageFromState(s, prevTimestamp);
      if (lastMsg?.role === 'assistant' && !lastMsg.isError) {
        return [...prev.slice(0, -1), msgData];
      }
      return [...prev, msgData];
    });
  }, []);

  const streamHandler = useStreamEventHandler({
    onUpdate: updateAssistantMessage,
  });

  useEffect(() => {
    if (!selectionKey?.startsWith('agency:')) return;
    setMessages([]);
    setActiveTaskId(null);
    setActiveAgencyTask(null);
    setLiveProgressLines([]);
    setPendingStartTaskId(null);
    currentTaskIdRef.current = null;
    stepContextRef.current = null;
    streamHandler.reset();
  }, [selectionKey, streamHandler.reset]);

  const addErrorMessage = useCallback((err: unknown) => {
    const errorText = formatErrorMessage(err);
    setMessages((prev) => [...prev, { role: 'assistant' as const, content: errorText, timestamp: new Date(), isError: true }]);
  }, []);

  const cancelTaskById = useCallback(
    (taskId: string) => {
      cancelTask.mutate(
        { id: taskId },
        {
          onError: (err) => {
            console.warn(`[agency-chat] failed to cancel task ${taskId}: ${err.message}`);
          },
        },
      );
    },
    [cancelTask],
  );

  const updateProgressStep = useCallback((part: Record<string, unknown>, status: AgencyProgressStep['status']) => {
    const id = typeof part.stepId === 'string' ? part.stepId : typeof part.stepName === 'string' ? part.stepName : '';
    if (!id) return;
    const name = typeof part.stepName === 'string' ? part.stepName : id;

    setProgressSteps((prev) => {
      const base = prev.length > 0 ? prev : [{ id, name, status: 'queued' as const }];
      const next = base.map((step) => {
        if (status === 'run' && step.status === 'run' && step.id !== id) return { ...step, status: 'done' as const };
        return step;
      });
      const index = next.findIndex((step) => step.id === id);
      const updated: AgencyProgressStep = {
        ...(index >= 0 ? next[index] : { id, name, status: 'queued' as const }),
        id,
        name,
        status,
        attempt: typeof part.attempt === 'number' ? part.attempt : index >= 0 ? next[index].attempt : undefined,
        maxRetries: typeof part.maxRetries === 'number' ? part.maxRetries : index >= 0 ? next[index].maxRetries : undefined,
        passed: typeof part.passed === 'boolean' ? part.passed : index >= 0 ? next[index].passed : undefined,
        feedback: typeof part.feedback === 'string' ? part.feedback : index >= 0 ? next[index].feedback : undefined,
      };
      if (index >= 0) {
        next[index] = updated;
        return next;
      }
      return [...next, updated];
    });
  }, []);

  const handleAgencyStreamPart = useCallback(
    (part: Record<string, unknown>) => {
      if (typeof part.taskId === 'string') currentTaskIdRef.current = part.taskId;

      if (part.type === 'step-start') {
        const stepId = typeof part.stepId === 'string' ? part.stepId : crypto.randomUUID();
        const stepName = typeof part.stepName === 'string' ? part.stepName : 'Step';
        const attempt = typeof part.attempt === 'number' ? part.attempt : Date.now();
        streamHandler.reset();
        stepContextRef.current = { stepKey: `${stepId}:${attempt}`, agentName: stepName, agentInput: '' };
        updateProgressStep(part, 'run');
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant' as const,
            content: '',
            timestamp: new Date(),
            agentName: stepName,
            agentInput: '',
            stepKey: `${stepId}:${attempt}`,
            parts: [],
          },
        ]);
        return;
      }

      if (part.type === 'step-done') {
        updateProgressStep(part, 'done');
        stepContextRef.current = null;
        return;
      }

      if (part.type === 'quality-gate-result') {
        updateProgressStep(part, part.passed === false ? 'error' : 'done');
        return;
      }

      if (part.type === 'text-delta') {
        const text =
          typeof part.text === 'string' ? part.text : typeof part.textDelta === 'string' ? part.textDelta : typeof part.delta === 'string' ? part.delta : '';
        if (text) streamHandler.handleChunk(text);
        return;
      }

      if (part.type === 'reasoning') {
        streamHandler.handleStreamEvent({ ...part, type: 'reasoning-delta', textDelta: part.text } as unknown as StreamEvent);
        return;
      }

      if (
        part.type === 'reasoning-delta' ||
        part.type === 'reasoning-start' ||
        part.type === 'reasoning-end' ||
        part.type === 'tool-call' ||
        part.type === 'tool-result'
      ) {
        streamHandler.handleStreamEvent(part as unknown as StreamEvent);
      }
    },
    [streamHandler, updateProgressStep],
  );

  useEffect(() => {
    if (!pendingStartTaskId) return;
    const timer = window.setTimeout(() => {
      const taskId = pendingStartTaskId;
      setPendingStartTaskId(null);
      startTask.mutate(
        { id: taskId },
        {
          onSuccess: (task) => {
            if (task) setActiveAgencyTask(task);
          },
          onError: (err) => {
            addErrorMessage(err);
            setIsStreaming(false);
            currentTaskIdRef.current = null;
          },
        },
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [addErrorMessage, pendingStartTaskId, startTask]);

  trpc.tasksRouter.subscribeTaskExecutionEvents.useSubscription(
    { taskId: activeTaskId ?? DISABLED_TASK_ID },
    {
      enabled: !!activeTaskId && selection?.type === 'agency',
      onData: (raw) => {
        const part = raw as unknown as Record<string, unknown>;
        const line = toLiveProgressLine(part);
        if (line) setLiveProgressLines((current) => appendLiveProgressLine(current, line));

        if (part.type === 'done') {
          setProgressSteps((prev) => prev.map((step) => (step.status === 'run' ? { ...step, status: 'done' } : step)));
          stepContextRef.current = null;
          currentTaskIdRef.current = null;
          setActiveTaskId(null);
          setIsStreaming(false);
          void activeTaskQuery.refetch();
          void activeTaskTimelineQuery.refetch();
          return;
        }

        if (part.type === 'error') {
          addErrorMessage(new Error(typeof part.error === 'string' ? part.error : 'Agency execution failed'));
          stepContextRef.current = null;
          currentTaskIdRef.current = null;
          setActiveTaskId(null);
          setIsStreaming(false);
          void activeTaskQuery.refetch();
          void activeTaskTimelineQuery.refetch();
          return;
        }

        handleAgencyStreamPart(part);
      },
      onError: (err) => {
        addErrorMessage(err);
        setIsStreaming(false);
      },
    },
  );

  const sendMessage = useCallback(
    async (prompt: string) => {
      if (!selection || !prompt.trim()) return;

      cancelledRef.current = false;
      setMessages((prev) => [...prev, { role: 'user', content: prompt, timestamp: new Date() }]);
      setIsStreaming(true);

      if (selection.type === 'agency') {
        try {
          const progress = buildProgressStepsFromAgency(agencyQuery.data as AgencyStepsSource | null | undefined);
          setProgressSteps(progress);
          setLiveProgressLines([]);
          setActiveAgencyTask(null);
          streamHandler.reset();
          stepContextRef.current = null;
          if (progress.length === 0) {
            addErrorMessage(new Error('This agency has no steps with agents configured.'));
            setIsStreaming(false);
            return;
          }
          const task = await createTask.mutateAsync({
            type: TaskType.AGENCY,
            agencyId: selection.id,
            input: prompt,
            autoStart: false,
          });
          if (!task) throw new Error('Task creation failed');
          currentTaskIdRef.current = task.id;
          setActiveTaskId(task.id);
          setActiveAgencyTask(task);
          setPendingStartTaskId(task.id);
        } catch (err) {
          if (!cancelledRef.current) addErrorMessage(err);
          setIsStreaming(false);
        }
        return;
      }

      try {
        if (!taskIdRef.current) {
          const task = await createTask.mutateAsync({ type: TaskType.RAW });
          if (!task) throw new Error('Task creation failed');
          taskIdRef.current = task.id;
        }
        currentTaskIdRef.current = taskIdRef.current;
        if (cancelledRef.current) {
          if (taskIdRef.current) cancelTaskById(taskIdRef.current);
          return;
        }

        streamHandler.reset();
        streamControllerRef.current = executeStream({
          input: {
            taskId: taskIdRef.current,
            userPrompt: prompt,
            agentId: selection.id,
          },
          onChunk: streamHandler.handleChunk,
          onStreamEvent: streamHandler.handleStreamEvent,
          onSubagentEvent: streamHandler.handleSubagentEvent,
          onError: (err) => {
            if (!cancelledRef.current) addErrorMessage(err);
          },
        });

        if (streamControllerRef.current?.promise) {
          await streamControllerRef.current.promise;
        }
      } catch (err) {
        if (!cancelledRef.current) addErrorMessage(err);
      } finally {
        stepContextRef.current = null;
        streamControllerRef.current = null;
        currentTaskIdRef.current = null;
        if (cancelledRef.current) {
          taskIdRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [selection, agencyQuery.data, createTask, streamHandler, addErrorMessage, cancelTaskById],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    taskIdRef.current = null;
    currentTaskIdRef.current = null;
    setActiveTaskId(null);
    setActiveAgencyTask(null);
    setLiveProgressLines([]);
  }, []);

  const stopGeneration = useCallback(() => {
    const currentTaskId = currentTaskIdRef.current;
    cancelledRef.current = true;
    streamControllerRef.current?.cancel();
    streamControllerRef.current = null;
    stepContextRef.current = null;
    setPendingStartTaskId(null);
    setIsStreaming(false);

    if (currentTaskId) {
      cancelTaskById(currentTaskId);
    }
  }, [cancelTaskById]);

  return {
    messages,
    isStreaming,
    selection,
    setSelection,
    progressSteps,
    activeAgencyTask,
    liveProgressLines,
    sendMessage,
    clearMessages,
    stopGeneration,
  };
}

function buildProgressStepsFromAgency(agency: AgencyStepsSource | null | undefined): AgencyProgressStep[] {
  return [...(agency?.steps ?? [])]
    .filter((step) => step.agent)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((step) => ({
      id: step.id,
      name: step.name || step.agent?.name || 'Step',
      status: 'queued' as const,
    }));
}
