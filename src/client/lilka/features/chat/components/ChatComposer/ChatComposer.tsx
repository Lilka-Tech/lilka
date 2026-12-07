import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentPicker, type AgentPickerItem } from '@/client/lilka/components/molecules/AgentPicker';
import { type AttachmentItem, AttachmentPicker } from '@/client/lilka/components/molecules/AttachmentPicker';
import { ComposerAttachmentChip } from '@/client/lilka/components/molecules/ComposerAttachmentChip';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, type PromptFileCandidate, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';
import { resolveLocalApiUrl } from '@/client/lilka/config';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { AcpOptionsBar } from '@/client/lilka/features/chat/components/AcpOptionsBar';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import { TEXTAREA_MIN_HEIGHT_PX, useAutoResizeTextarea } from '@/client/lilka/hooks/useAutoResizeTextarea';
import type { QueuedConversationMessage } from '@/client/lilka/hooks/useConversationStream';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { ContextWindowControl } from '../ContextWindowControl';
import { GoalDialog } from '../GoalDialog';

export interface FileComposerAttachment {
  kind?: 'file';
  id: string;
  name: string;
  extension: string;
  size: number;
  file?: File;
  path?: string;
  mimeType?: string;
  previewUrl?: string;
}

export interface ReviewCommentAttachment {
  kind: 'review-comment';
  id: string;
  name?: string;
  path?: string;
  filePath: string;
  line: number;
  selectedText: string;
  comment: string;
}

export type ReviewLineCommentPayload = {
  id: string;
  filePath: string;
  line: number;
  content: string;
  comment: string;
};

export type ChatComposerAttachment = FileComposerAttachment | ReviewCommentAttachment;
export type CommandInvocation = {
  commandId?: string;
  commandOrigin: 'harness' | 'acp-native';
  commandName: string;
};

export function isReviewCommentAttachment(attachment: ChatComposerAttachment): attachment is ReviewCommentAttachment {
  return attachment.kind === 'review-comment';
}

export function buildComposerSubmission(text: string, attachments: ChatComposerAttachment[]) {
  const reviewContext = attachments
    .filter(isReviewCommentAttachment)
    .map((attachment) =>
      [uiText('chat.comment.on.a03f21', { value0: attachment.filePath, value1: attachment.line }), `> ${attachment.selectedText}`, '', attachment.comment].join(
        '\n',
      ),
    )
    .join('\n\n');
  return {
    text: [text.trim(), reviewContext].filter(Boolean).join('\n\n'),
    attachments: attachments.filter((attachment): attachment is FileComposerAttachment => !isReviewCommentAttachment(attachment)),
  };
}

export function ReviewCommentAttachmentCard({ attachment, onRemove }: { attachment: ReviewCommentAttachment; onRemove: () => void }) {
  return (
    <ComposerAttachmentChip
      icon="Code"
      title={`${attachment.filePath}:${attachment.line}`}
      subtitle={`${attachment.selectedText} — ${attachment.comment}`}
      monoTitle
      onRemove={onRemove}
      removeAriaLabel={uiText('chat.remove.comment.on.line.c135fc', { value0: attachment.filePath, value1: attachment.line })}
    />
  );
}

function QueuedMessageRow({
  message,
  index,
  canSteer,
  onUpdate,
  onRemove,
  onSteer,
}: {
  message: QueuedConversationMessage;
  index: number;
  canSteer: boolean;
  onUpdate?: (id: string, text: string) => void;
  onRemove?: (id: string) => void;
  onSteer?: (id: string) => void | Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.userPrompt);
  const attachmentCount = message.attachments?.length ?? 0;

  const save = () => {
    const trimmed = draft.trim();
    if (!trimmed && attachmentCount === 0) return;
    onUpdate?.(message.id, trimmed);
    setEditing(false);
  };

  return (
    <div
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        padding: '7px 8px',
        background: 'var(--lk-bg)',
      }}
    >
      {editing ? (
        <textarea
          aria-label={uiText('chat.edit.queued.message.bbe96b', { value0: index + 1 })}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          style={{
            width: '100%',
            resize: 'vertical',
            border: '1px solid var(--lk-border)',
            borderRadius: 6,
            background: 'var(--lk-panel)',
            color: 'var(--lk-fg)',
            padding: 6,
            font: 'inherit',
          }}
        />
      ) : (
        <div
          style={{
            fontSize: 12,
            lineHeight: 1.4,
            color: 'var(--lk-fg)',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          {message.userPrompt || uiText('chat.attachment.s.8f6131', { value0: attachmentCount })}
        </div>
      )}
      {attachmentCount > 0 && (
        <div style={{ marginTop: 3, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
          {attachmentCount} {uiText('components.attachments.5881c5')}
        </div>
      )}
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 4,
          marginTop: 5,
        }}
      >
        {editing ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(message.userPrompt);
                setEditing(false);
              }}
            >
              {uiText('components.cancel.c111e0')}
            </Button>
            <Button variant="default" size="sm" onClick={save}>
              {uiText('chat.save.93bf2d')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              {uiText('chat.edit.2b5f23')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onRemove?.(message.id)}>
              {uiText('chat.remove.4bd4ea')}
            </Button>
            {canSteer && onSteer && (
              <Button
                variant="default"
                size="sm"
                onClick={() => void onSteer(message.id)}
                title={uiText('chat.stop.the.current.response.and.process.this.message.4fdae2')}
              >
                {uiText('components.steer.f56865')}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export interface ChatComposerProps {
  onSend: (text: string, attachments: ChatComposerAttachment[], command?: CommandInvocation) => void | Promise<void>;
  onQueue?: (text: string, attachments: ChatComposerAttachment[], command?: CommandInvocation) => void | Promise<void>;
  onStop?: () => void | Promise<unknown>;
  queuedMessages?: QueuedConversationMessage[];
  onUpdateQueuedMessage?: (id: string, text: string) => void;
  onRemoveQueuedMessage?: (id: string) => void;
  onSteerQueuedMessage?: (id: string) => void | Promise<void>;
  generating?: boolean;
  disabled?: boolean;
  /** Block submission while leaving the draft editable during preparation. */
  sendDisabled?: boolean;
  placeholder?: string;
  fileCandidates?: PromptFileCandidate[];
  agents?: AgentPickerItem[];
  selectedAgentId?: string | null;
  onAgentChange?: (agentId: string) => void;
  agentSelectionDisabled?: boolean;
  /** Opens the create-agent flow when no agents are available. */
  onCreateAgent?: () => void;
  /** Opens the import-agent flow when no agents are available (project scope). */
  onImportAgent?: () => void;
  value?: string;
  onValueChange?: (value: string) => void;
  attachments?: ChatComposerAttachment[];
  onAttachmentsChange?: (attachments: ChatComposerAttachment[]) => void;
  acpProvider?: { id: string; name: string; command: string } | null;
  /** When false, the composer hides ACP config options (e.g. agent uses model fallbacks after ACP). */
  showAcpOptions?: boolean;
  acpAgentId?: string | null;
  /** Conversation whose ACP option selections persist independently (per chat). */
  acpConversationId?: string | null;
  acpDiscovery?: AcpDiscoveryResultResponse | null;
  acpWarmStatus?: AcpWarmSessionStatus;
  acpWarmSessionId?: string | null;
  onAcpRefresh?: () => void;
  onAcpDiscoveryUpdate?: (discovery: AcpDiscoveryResultResponse) => void;
  /** Active project ID — forwarded to AttachmentPicker for recordings/harness items. */
  projectId?: string | null;
  /** Enables the persistent-goal entry point for agent conversations backed by a project. */
  goalEnabled?: boolean;
  workspaceControl?: ReactNode;
  /** True only when the effective internal model explicitly declares audio input. ACP remains false. */
  nativeAudioInput?: boolean;
  contextWindow?: {
    conversationId: string;
    usage?: {
      estimated?: boolean;
      inputTokens?: number;
      totalTokens?: number;
      contextWindow?: number;
      effectiveContextWindow?: number;
    } | null;
    fallbackContextWindow?: number | null;
  };
}

function _extractExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return '';
  return name.slice(idx + 1).toLowerCase();
}

export function ChatComposer({
  onSend,
  onQueue,
  onStop,
  queuedMessages = [],
  onUpdateQueuedMessage,
  onRemoveQueuedMessage,
  onSteerQueuedMessage,
  generating = false,
  disabled = false,
  sendDisabled = false,
  placeholder = uiText('chat.ask.anything.enter.to.send.e7db68'),
  fileCandidates = [],
  agents = [],
  selectedAgentId = null,
  onAgentChange,
  agentSelectionDisabled = false,
  onCreateAgent,
  onImportAgent,
  value,
  onValueChange,
  attachments: controlledAttachments,
  onAttachmentsChange,
  acpProvider = null,
  showAcpOptions = true,
  acpAgentId = null,
  acpConversationId = null,
  acpDiscovery = null,
  acpWarmStatus = 'idle',
  acpWarmSessionId = null,
  onAcpRefresh,
  onAcpDiscoveryUpdate,
  projectId = null,
  goalEnabled = false,
  workspaceControl,
  nativeAudioInput = false,
  contextWindow,
}: ChatComposerProps) {
  const inRouter = useInRouterContext();
  const api = trpc.useUtils();
  const currentAgentId = useRef(selectedAgentId);
  currentAgentId.current = selectedAgentId;
  const [executorUnavailable, setExecutorUnavailable] = useState(false);
  const [internalText, setInternalText] = useState(value ?? '');
  const [internalAttachments, setInternalAttachments] = useState<ChatComposerAttachment[]>([]);
  const [selectedCommand, setSelectedCommand] = useState<CommandInvocation | undefined>();
  const draftRevision = useRef(0);
  const [submissionError, setSubmissionError] = useState<{
    message: string;
    text: string;
    attachmentNames: string[];
  } | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalPending, setGoalPending] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  // The textarea is driven by local state so keystrokes and clear-on-send render
  // instantly, without waiting on the top-level draft store to re-render the whole
  // chat shell. The controlled `value` prop is treated as an *external* source
  // (conversation switch, voice transcription append, restored draft): we mirror it
  // into local state only when it diverges from what we last pushed upstream.
  const lastSyncedValueRef = useRef<string | undefined>(value);
  useEffect(() => {
    if (value === undefined) return;
    if (value === lastSyncedValueRef.current) return;
    lastSyncedValueRef.current = value;
    setInternalText(value);
  }, [value]);

  // Persistence to the draft store is deferred to idle time so it never blocks the
  // visible update. Losing at most a trailing debounce on unmount is acceptable for
  // a draft; submit clears it synchronously anyway.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushDraftPersist = (v: string) => {
    lastSyncedValueRef.current = v;
    onValueChange?.(v);
  };
  const scheduleDraftPersist = (v: string) => {
    if (!onValueChange) return;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      flushDraftPersist(v);
    }, 120);
  };
  useEffect(
    () => () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    },
    [],
  );

  const text = internalText;
  const attachments = controlledAttachments !== undefined ? controlledAttachments : internalAttachments;

  const handleTextChange = (v: string, options?: { immediatePersist?: boolean }) => {
    draftRevision.current++;
    setSelectedCommand((current) => {
      if (!current) return undefined;
      const leading = v.trimStart().toLocaleLowerCase();
      const command = `/${current.commandName.toLocaleLowerCase()}`;
      return leading === command || leading.startsWith(`${command} `) ? current : undefined;
    });
    setInternalText(v);
    if (options?.immediatePersist) {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      flushDraftPersist(v);
    } else {
      scheduleDraftPersist(v);
    }
  };

  const handleAttachmentsChange = (v: ChatComposerAttachment[]) => {
    draftRevision.current++;
    setInternalAttachments(v);
    onAttachmentsChange?.(v);
  };

  const [assistIndex, setAssistIndex] = useState(0);
  const { textareaRef, resizeTextarea } = useAutoResizeTextarea(text);
  const assist = usePromptAssist({
    value: text,
    projectId: projectId ?? undefined,
    fileCandidates,
    nativeCommands: acpDiscovery?.availableCommands ?? [],
  });
  const assistOpen = assist.isOpen && assistIndex < assist.options.length;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [voiceState, setVoiceState] = useState<'idle' | 'requesting' | 'recording' | 'processing' | 'error'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceModel, setVoiceModel] = useState<string | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const retryBlobRef = useRef<Blob | null>(null);

  useEffect(
    () => () =>
      voiceStreamRef.current?.getTracks().forEach((track) => {
        track.stop();
      }),
    [],
  );

  const processVoiceBlob = async (blob: Blob) => {
    setVoiceState('processing');
    setVoiceError(null);
    retryBlobRef.current = blob;
    try {
      const response = await fetch(resolveLocalApiUrl(`/api/audio-prompts?transcribe=${nativeAudioInput ? 'false' : 'true'}`), {
        method: 'POST',
        headers: { 'content-type': blob.type || 'audio/webm' },
        body: blob,
      });
      const result = (await response.json()) as {
        error?: string;
        id?: string;
        path?: string;
        name?: string;
        mimeType?: string;
        size?: number;
        transcript?: string | null;
        model?: string | null;
        previewUrl?: string;
      };
      if (!response.ok || !result.path) throw new Error(result.error || uiText('chat.could.not.process.the.recording.8bab71'));
      if (nativeAudioInput) {
        handleAttachmentsChange([
          ...attachments,
          {
            id: result.id ?? crypto.randomUUID(),
            name: result.name ?? 'prompt.webm',
            extension: 'webm',
            size: result.size ?? blob.size,
            path: result.path,
            mimeType: result.mimeType ?? blob.type,
            previewUrl: result.previewUrl,
          },
        ]);
      } else {
        const transcript = result.transcript?.trim();
        if (!transcript) throw new Error(uiText('chat.whisper.found.no.speech.in.the.recording.5a2fbd'));
        handleTextChange([text.trim(), transcript].filter(Boolean).join(text.trim() ? '\n\n' : ''));
        setVoiceModel(result.model ?? 'base');
      }
      retryBlobRef.current = null;
      setVoiceState('idle');
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : uiText('chat.could.not.process.the.recording.8bab71'));
      setVoiceState('error');
    }
  };

  const startVoiceRecording = async () => {
    setVoiceState('requesting');
    setVoiceError(null);
    setVoiceModel(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ['audio/webm;codecs=opus', 'audio/webm'].find((mime) => MediaRecorder.isTypeSupported(mime));
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      voiceStreamRef.current = stream;
      voiceRecorderRef.current = recorder;
      voiceChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) voiceChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => {
          track.stop();
        });
        voiceStreamRef.current = null;
        const blob = new Blob(voiceChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        voiceChunksRef.current = [];
        if (blob.size > 0) void processVoiceBlob(blob);
        else {
          setVoiceError(uiText('chat.the.recording.is.empty.a97fec'));
          setVoiceState('error');
        }
      };
      recorder.start(250);
      setVoiceState('recording');
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : uiText('chat.could.not.access.the.microphone.7f2bb2'));
      setVoiceState('error');
    }
  };

  const stopVoiceRecording = () => voiceRecorderRef.current?.state === 'recording' && voiceRecorderRef.current.stop();
  const cancelVoiceRecording = () => {
    const recorder = voiceRecorderRef.current;
    if (recorder) recorder.onstop = null;
    if (recorder?.state === 'recording') recorder.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    voiceStreamRef.current = null;
    voiceChunksRef.current = [];
    retryBlobRef.current = null;
    setVoiceState('idle');
    setVoiceError(null);
  };

  const handleSubmit = async (mode: 'send' | 'queue' = 'send') => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || sendDisabled || isSubmitting) return;
    if (requiresAgentSelection && (!selectedAgentId || agents.length === 0)) return;
    const submittedRevision = draftRevision.current;
    const submittedText = text;
    const submittedAttachments = attachments;
    const submittedCommand = selectedCommand;
    setIsSubmitting(true);
    // Read-only preflight preserves the visible draft and attachments before dispatch.
    if (selectedAgentId && mode === 'send') {
      try {
        const diagnostic = await api.messageRouter.queryExecutorReadiness.fetch({ agentId: selectedAgentId, ...(projectId ? { projectId } : {}) });
        if (currentAgentId.current !== selectedAgentId) {
          setIsSubmitting(false);
          return;
        }
        if (diagnostic.status === 'unavailable') {
          setExecutorUnavailable(true);
          setIsSubmitting(false);
          return;
        }
        setExecutorUnavailable(false);
      } catch (error) {
        setSubmissionError({
          message: error instanceof Error ? error.message : uiText('qa.executor.check.failed'),
          text: submittedText,
          attachmentNames: submittedAttachments.map((item) => item.name ?? item.id),
        });
        setIsSubmitting(false);
        return;
      }
    }
    // Clear the visible textarea and flush the empty draft synchronously so the
    // composer frees up instantly for the next message.
    if (draftRevision.current === submittedRevision) {
      handleTextChange('', { immediatePersist: true });
      handleAttachmentsChange([]);
    }
    const clearedRevision = draftRevision.current;
    setSubmissionError(null);
    try {
      const submission = buildComposerSubmission(trimmed, submittedAttachments);
      const action = mode === 'queue' ? onQueue : onSend;
      await action?.(submission.text, submission.attachments, submittedCommand);
    } catch (error) {
      console.error('Failed to send message:', error);
      setSubmissionError({
        message: error instanceof Error ? error.message : uiText('chat.could.not.send.the.message.68d402'),
        text: submittedText,
        attachmentNames: submittedAttachments.map((item) => item.name ?? item.id),
      });
      if (draftRevision.current === clearedRevision) {
        handleTextChange(submittedText, { immediatePersist: true });
        handleAttachmentsChange(submittedAttachments);
        setSelectedCommand(submittedCommand);
      }
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    } finally {
      setIsSubmitting(false);
    }
  };

  const startGoal = async (objective: string) => {
    setGoalPending(true);
    setGoalError(null);
    try {
      await onSend(`/goal ${objective}`, [], undefined);
      setGoalOpen(false);
    } catch (error) {
      setGoalError(error instanceof Error ? error.message : uiText('goal.start.failed'));
    } finally {
      setGoalPending(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (assistOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAssistIndex((val) => (val + 1) % assist.options.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAssistIndex((val) => (val - 1 + assist.options.length) % assist.options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const selected = assist.options[Math.min(assistIndex, assist.options.length - 1)];
        if (selected) selectAssistOption(selected);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAssistIndex(assist.options.length);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit(generating ? 'queue' : 'send');
    }
  };

  const selectAssistOption = (option: (typeof assist.options)[number]) => {
    handleTextChange(assist.apply(option));
    if (option.commandOrigin === 'builtin') {
      setSelectedCommand(undefined);
    } else if (option.commandOrigin) {
      setSelectedCommand({
        commandId: option.commandId,
        commandOrigin: option.commandOrigin,
        commandName: option.label,
      });
    }
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleAttachmentsSelected = (next: AttachmentItem[]) => {
    handleAttachmentsChange([...attachments, ...(next as ChatComposerAttachment[])]);
  };

  const removeAttachment = (id: string) => {
    const removed = attachments.find((a) => a.id === id);
    handleAttachmentsChange(attachments.filter((a) => a.id !== id));
    // Removing a review-comment chip must also clear its balloon/highlight in the
    // diff and agent-response selection layers, which listen for this event.
    if (removed && isReviewCommentAttachment(removed)) {
      window.dispatchEvent(new CustomEvent('lilka:work:remove-review-from-chat', { detail: { id } }));
    }
  };

  const requiresAgentSelection = Boolean(onAgentChange);
  const canSend =
    !disabled &&
    !sendDisabled &&
    !isSubmitting &&
    (text.trim().length > 0 || attachments.length > 0) &&
    (!requiresAgentSelection || (agents.length > 0 && Boolean(selectedAgentId)));
  const showAgentPicker = Boolean(onAgentChange) && agents.length > 0;
  const showAgentSetupActions = Boolean(onAgentChange) && agents.length === 0 && (onCreateAgent || onImportAgent);

  const borderedIconButtonStyle = {
    height: 28,
    width: 28,
    minHeight: 28,
    minWidth: 28,
    border: '1px solid var(--lk-border)',
    borderRadius: 6,
    justifyContent: 'center',
  } as const;

  return (
    <div
      style={{
        width: '100%',
        padding: '12px 20px 20px',
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: CHAT_CONTENT_MAX_WIDTH,
          position: 'relative',
        }}
      >
        {executorUnavailable ? (
          <div role="alert" style={{ padding: 10, color: 'var(--lk-fg)' }}>
            <p>{uiText('qa.executor.unavailable')}</p>
            {inRouter ? (
              <>
                <Link to="/projects?view=console&section=providers">{uiText('qa.executor.configure')}</Link>
                {' · '}
                <Link to="/projects?view=console&section=acp">{uiText('integrations.acp.name')}</Link>
              </>
            ) : (
              <>
                <a href="/projects?view=console&section=providers">{uiText('qa.executor.configure')}</a>
                {' · '}
                <a href="/projects?view=console&section=acp">{uiText('integrations.acp.name')}</a>
              </>
            )}
          </div>
        ) : null}
        {submissionError && (
          <div
            role="alert"
            style={{
              marginBottom: 8,
              color: 'var(--lk-danger)',
              overflowWrap: 'anywhere',
            }}
          >
            {uiText('chat.send.failed.4dabed')} {submissionError.message}
            <details>
              <summary>{uiText('chat.message.not.sent.4cce61')}</summary>
              <pre style={{ whiteSpace: 'pre-wrap' }}>{submissionError.text}</pre>
              {submissionError.attachmentNames.length > 0 && (
                <p>
                  {uiText('components.attachments.3234f6')} {submissionError.attachmentNames.join(', ')}
                </p>
              )}
            </details>
          </div>
        )}
        {assistOpen && <PromptAssistPanel options={assist.options} activeIndex={assistIndex} onSelect={selectAssistOption} />}
        <div
          className="lk-chat-composer"
          style={{
            border: '1px solid color-mix(in oklab, var(--lk-border-strong) 72%, transparent)',
            borderRadius: 12,
            boxShadow: 'none',
            padding: 10,
            opacity: disabled ? 0.6 : 1,
          }}
        >
          {queuedMessages.length > 0 && (
            <div
              role="region"
              aria-label={uiText('chat.message.queue.edd63d')}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                marginBottom: 10,
              }}
            >
              <div
                role="status"
                aria-live="polite"
                style={{
                  fontSize: 11,
                  fontWeight: 650,
                  color: 'var(--lk-fg-2)',
                }}
              >
                {uiText('chat.progress.queued', { count: queuedMessages.length })}
              </div>
              {queuedMessages.map((message, index) => (
                <QueuedMessageRow
                  key={message.id}
                  message={message}
                  index={index}
                  canSteer={generating}
                  onUpdate={onUpdateQueuedMessage}
                  onRemove={onRemoveQueuedMessage}
                  onSteer={onSteerQueuedMessage}
                />
              ))}
            </div>
          )}
          {attachments.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: 10,
              }}
            >
              {attachments.map((attachment) =>
                isReviewCommentAttachment(attachment) ? (
                  <ReviewCommentAttachmentCard key={attachment.id} attachment={attachment} onRemove={() => removeAttachment(attachment.id)} />
                ) : attachment.mimeType?.startsWith('audio/') && attachment.previewUrl ? (
                  <div
                    key={attachment.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 6px',
                      border: '1px solid var(--lk-border)',
                      borderRadius: 6,
                    }}
                  >
                    {/* biome-ignore lint/a11y/useMediaCaption: this is the user's unsubmitted raw prompt; a transcript does not exist on the native-audio path. */}
                    <audio
                      controls
                      preload="metadata"
                      src={attachment.previewUrl}
                      style={{ height: 28, maxWidth: 260 }}
                      aria-label={uiText('chat.play.8063b3', { value0: attachment.name })}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => removeAttachment(attachment.id)}
                      aria-label={uiText('chat.remove.4e5e5e', { value0: attachment.name })}
                    >
                      <Icon name="X" size="sm" />
                    </Button>
                  </div>
                ) : (
                  <FileAttachmentChip
                    key={attachment.id}
                    name={attachment.name}
                    extension={attachment.extension}
                    onRemove={() => removeAttachment(attachment.id)}
                  />
                ),
              )}
            </div>
          )}
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              handleTextChange(e.target.value);
              setAssistIndex(0);
              resizeTextarea(e.target);
            }}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.items)
                .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
                .map((item) => item.getAsFile())
                .filter((file): file is File => file !== null);
              if (!files.length) return;
              event.preventDefault();
              handleAttachmentsSelected(
                files.map((file) => ({
                  id: crypto.randomUUID(),
                  name: file.name || 'clipboard.png',
                  extension: file.name.split('.').pop() || 'png',
                  size: file.size,
                  file,
                  mimeType: file.type,
                })),
              );
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              requiresAgentSelection && (!selectedAgentId || agents.length === 0) ? uiText('chat.choose.an.agent.to.get.started.a3a41e') : placeholder
            }
            disabled={disabled || (requiresAgentSelection && (!selectedAgentId || agents.length === 0))}
            style={{
              width: '100%',
              padding: '4px 6px',
              border: 0,
              background: 'transparent',
              resize: 'none',
              minHeight: TEXTAREA_MIN_HEIGHT_PX,
              overflowY: 'hidden',
              fontSize: 13.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg)',
              fontFamily: 'inherit',
            }}
            aria-label={uiText('components.message.eaffb6')}
          />
          {workspaceControl && <div style={{ marginTop: 4, marginBottom: 6 }}>{workspaceControl}</div>}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 4,
              position: 'relative',
              flexWrap: 'wrap',
            }}
          >
            <AttachmentPicker filesOnly disabled={disabled} onAttachmentsSelected={handleAttachmentsSelected} projectId={projectId} />
            {goalEnabled ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                disabled={disabled || sendDisabled || generating || isSubmitting}
                onClick={() => {
                  setGoalError(null);
                  setGoalOpen(true);
                }}
                aria-label={uiText('goal.action.start')}
                title={uiText('goal.action.start')}
                style={borderedIconButtonStyle}
              >
                <Icon name="Flag" size="sm" />
              </Button>
            ) : null}
            {showAgentSetupActions && onImportAgent ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={onImportAgent}
                aria-label={uiText('chat.import.agent.c10db7')}
                title={uiText('chat.import.agent.c10db7')}
                style={borderedIconButtonStyle}
              >
                <Icon name="FolderImport" size="sm" />
              </Button>
            ) : null}
            {showAgentSetupActions && onCreateAgent ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={onCreateAgent}
                aria-label={uiText('agents.create.agent.ba3b25')}
                title={uiText('agents.create.agent.ba3b25')}
                style={borderedIconButtonStyle}
              >
                <Icon name="Plus" size="sm" />
              </Button>
            ) : null}
            {voiceState === 'requesting' && (
              <span role="status" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                {uiText('components.requesting.microphone.265d27')}
              </span>
            )}
            {voiceState === 'processing' && (
              <span role="status" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                {nativeAudioInput ? uiText('chat.preparing.audio.735f76') : uiText('components.transcribing.491522')}
              </span>
            )}
            {voiceState === 'error' && (
              <span
                role="alert"
                title={voiceError ?? undefined}
                style={{
                  maxWidth: 240,
                  fontSize: 11,
                  color: 'var(--lk-err)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {voiceError}
              </span>
            )}
            {voiceModel && (
              <span role="status" style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                {uiText('chat.transcribed.with.whisper.0153f8')} {voiceModel}
              </span>
            )}
            {showAcpOptions && acpProvider && acpAgentId && (
              <AcpOptionsBar
                projectId={projectId}
                agentId={acpAgentId}
                conversationId={acpConversationId}
                acpProvider={acpProvider}
                discovery={acpDiscovery}
                warmStatus={acpWarmStatus}
                warmSessionId={acpWarmSessionId}
                onRefresh={() => onAcpRefresh?.()}
                onDiscoveryUpdate={onAcpDiscoveryUpdate}
              />
            )}
            <div style={{ flex: 1 }} />
            {contextWindow && <ContextWindowControl {...contextWindow} projectId={projectId} disabled={disabled || generating} />}
            {showAgentPicker && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  minWidth: 0,
                }}
              >
                <AgentPicker
                  agents={agents}
                  value={selectedAgentId}
                  onChange={(agentId) => onAgentChange?.(agentId)}
                  disabled={agentSelectionDisabled}
                  compact
                />
              </div>
            )}
            {voiceState === 'recording' ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  onClick={cancelVoiceRecording}
                  aria-label={uiText('chat.cancel.recording.d2b396')}
                  title={uiText('chat.cancel.recording.d2b396')}
                  style={borderedIconButtonStyle}
                >
                  <Icon name="X" size="sm" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  onClick={stopVoiceRecording}
                  aria-label={uiText('chat.stop.recording.422858')}
                  title={uiText('chat.stop.recording.422858')}
                  style={{ ...borderedIconButtonStyle, color: 'var(--lk-err)' }}
                >
                  <Icon name="Stop" size="sm" />
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                disabled={disabled || voiceState === 'requesting' || voiceState === 'processing'}
                onClick={() => (voiceState === 'error' && retryBlobRef.current ? void processVoiceBlob(retryBlobRef.current) : void startVoiceRecording())}
                aria-label={voiceState === 'error' ? uiText('chat.retry.processing.the.recording.501bcb') : uiText('components.record.voice.prompt.dae815')}
                title={nativeAudioInput ? uiText('chat.record.audio.to.send.to.the.model.fd1dc6') : uiText('chat.record.and.transcribe.with.whisper.5ab3a6')}
                style={borderedIconButtonStyle}
              >
                <Icon name="Mic" size="sm" />
              </Button>
            )}
            {generating && onStop ? (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => void onStop()}
                aria-label={uiText('chat.stop.generation.8390f7')}
                title={uiText('chat.stop.generation.8390f7')}
                style={{ ...borderedIconButtonStyle, color: 'var(--lk-err)' }}
              >
                <Icon name="Stop" size="sm" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => void handleSubmit('send')}
                disabled={!canSend}
                aria-label={uiText('chat.send.a91a95')}
                title={uiText('chat.send.a91a95')}
                style={borderedIconButtonStyle}
              >
                <Icon name="Send" size="sm" />
              </Button>
            )}
          </div>
        </div>
      </div>
      <GoalDialog
        isOpen={goalOpen}
        isPending={goalPending}
        errorMessage={goalError}
        onCancel={() => {
          if (!goalPending) setGoalOpen(false);
        }}
        onConfirm={(objective) => void startGoal(objective)}
      />
    </div>
  );
}
