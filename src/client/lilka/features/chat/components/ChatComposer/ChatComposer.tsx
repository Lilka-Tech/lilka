import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentPicker, type AgentPickerItem } from '@/client/lilka/components/molecules/AgentPicker';
import { type AttachmentItem, AttachmentPicker } from '@/client/lilka/components/molecules/AttachmentPicker';
import { ComposerAttachmentChip } from '@/client/lilka/components/molecules/ComposerAttachmentChip';
import { FileAttachmentChip } from '@/client/lilka/components/molecules/FileAttachmentChip';
import { PromptAssistPanel, type PromptFileCandidate, usePromptAssist } from '@/client/lilka/components/molecules/PromptAssist';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { AcpOptionsBar } from '@/client/lilka/features/chat/components/AcpOptionsBar';
import type { AcpWarmSessionStatus } from '@/client/lilka/hooks/useAcpWarmSession';
import type { QueuedConversationMessage } from '@/client/lilka/hooks/useConversationStream';
import { TEXTAREA_MIN_HEIGHT_PX, useAutoResizeTextarea } from '@/client/lilka/hooks/useAutoResizeTextarea';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export interface FileComposerAttachment {
  kind?: 'file';
  id: string;
  name: string;
  extension: string;
  size: number;
  file?: File;
  path?: string;
  mimeType?: string;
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

export type ChatComposerAttachment = FileComposerAttachment | ReviewCommentAttachment;

export function isReviewCommentAttachment(attachment: ChatComposerAttachment): attachment is ReviewCommentAttachment {
  return attachment.kind === 'review-comment';
}

export function buildComposerSubmission(text: string, attachments: ChatComposerAttachment[]) {
  const reviewContext = attachments
    .filter(isReviewCommentAttachment)
    .map((attachment) => [`Comentário em ${attachment.filePath}:${attachment.line}`, `> ${attachment.selectedText}`, '', attachment.comment].join('\n'))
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
      removeAriaLabel={`Remover comentário em ${attachment.filePath}, linha ${attachment.line}`}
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
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: '7px 8px', background: 'var(--lk-bg)' }}>
      {editing ? (
        <textarea
          aria-label={`Editar mensagem ${index + 1} da fila`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          style={{ width: '100%', resize: 'vertical', border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-panel)', color: 'var(--lk-fg)', padding: 6, font: 'inherit' }}
        />
      ) : (
        <div style={{ fontSize: 12, lineHeight: 1.4, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {message.userPrompt || `${attachmentCount} anexo(s)`}
        </div>
      )}
      {attachmentCount > 0 && <div style={{ marginTop: 3, fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{attachmentCount} anexo(s)</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4, marginTop: 5 }}>
        {editing ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => { setDraft(message.userPrompt); setEditing(false); }}>Cancelar</Button>
            <Button variant="default" size="sm" onClick={save}>Salvar</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>Editar</Button>
            <Button variant="ghost" size="sm" onClick={() => onRemove?.(message.id)}>Remover</Button>
            {canSteer && onSteer && (
              <Button variant="default" size="sm" onClick={() => void onSteer(message.id)} title="Interromper a resposta atual e processar esta mensagem">
                Direcionar
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export interface ChatComposerProps {
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  onQueue?: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
  onStop?: () => void | Promise<unknown>;
  onActivity?: () => void;
  queuedMessages?: QueuedConversationMessage[];
  onUpdateQueuedMessage?: (id: string, text: string) => void;
  onRemoveQueuedMessage?: (id: string) => void;
  onSteerQueuedMessage?: (id: string) => void | Promise<void>;
  generating?: boolean;
  queuedCount?: number;
  disabled?: boolean;
  placeholder?: string;
  fileCandidates?: PromptFileCandidate[];
  agents?: AgentPickerItem[];
  selectedAgentId?: string | null;
  onAgentChange?: (agentId: string) => void;
  value?: string;
  onValueChange?: (value: string) => void;
  attachments?: ChatComposerAttachment[];
  onAttachmentsChange?: (attachments: ChatComposerAttachment[]) => void;
  acpProvider?: { id: string; name: string; command: string } | null;
  acpAgentId?: string | null;
  acpDiscovery?: AcpDiscoveryResultResponse | null;
  acpWarmStatus?: AcpWarmSessionStatus;
  onAcpRefresh?: () => void;
  /** Active project ID — forwarded to AttachmentPicker for recordings/harness items. */
  projectId?: string | null;
  workspaceControl?: ReactNode;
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
  onActivity,
  queuedMessages = [],
  onUpdateQueuedMessage,
  onRemoveQueuedMessage,
  onSteerQueuedMessage,
  generating = false,
  queuedCount = 0,
  disabled = false,
  placeholder = 'Pergunte algo… · Enter para enviar',
  fileCandidates = [],
  agents = [],
  selectedAgentId = null,
  onAgentChange,
  value,
  onValueChange,
  attachments: controlledAttachments,
  onAttachmentsChange,
  acpProvider = null,
  acpAgentId = null,
  acpDiscovery = null,
  acpWarmStatus = 'idle',
  onAcpRefresh,
  projectId = null,
  workspaceControl,
}: ChatComposerProps) {
  const [internalText, setInternalText] = useState('');
  const [internalAttachments, setInternalAttachments] = useState<ChatComposerAttachment[]>([]);

  const text = value !== undefined ? value : internalText;
  const attachments = controlledAttachments !== undefined ? controlledAttachments : internalAttachments;

  const handleTextChange = (v: string) => {
    setInternalText(v);
    onValueChange?.(v);
  };

  const handleAttachmentsChange = (v: ChatComposerAttachment[]) => {
    setInternalAttachments(v);
    onAttachmentsChange?.(v);
  };

  const [assistIndex, setAssistIndex] = useState(0);
  const { textareaRef, resizeTextarea } = useAutoResizeTextarea(text);
  const assist = usePromptAssist({ value: text, fileCandidates });
  const assistOpen = assist.isOpen && assistIndex < assist.options.length;

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (mode: 'send' | 'queue' = 'send') => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || isSubmitting) return;
    const submittedText = text;
    const submittedAttachments = attachments;
    setIsSubmitting(true);
    handleTextChange('');
    handleAttachmentsChange([]);
    try {
      const submission = buildComposerSubmission(trimmed, submittedAttachments);
      const action = mode === 'queue' ? onQueue : onSend;
      await action?.(submission.text, submission.attachments);
    } catch (error) {
      console.error('Failed to send message:', error);
      handleTextChange(submittedText);
      handleAttachmentsChange(submittedAttachments);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    } finally {
      setIsSubmitting(false);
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
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleAttachmentsSelected = (next: AttachmentItem[]) => {
    handleAttachmentsChange([...attachments, ...(next as ChatComposerAttachment[])]);
  };

  const removeAttachment = (id: string) => {
    handleAttachmentsChange(attachments.filter((a) => a.id !== id));
  };

  const canSend = !disabled && !isSubmitting && (text.trim().length > 0 || attachments.length > 0);
  const showAgentPicker = agents.length > 0 && Boolean(onAgentChange);

  return (
    <div style={{ width: '100%', padding: '12px 20px 20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: CHAT_CONTENT_MAX_WIDTH, position: 'relative' }}>
        {assistOpen && <PromptAssistPanel options={assist.options} activeIndex={assistIndex} onSelect={selectAssistOption} />}
        <div
          style={{
            background: 'var(--lk-panel)',
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 12,
            boxShadow: 'var(--lk-sh-3)',
            padding: 10,
            opacity: disabled ? 0.6 : 1,
          }}
        >
          {queuedMessages.length > 0 && (
            <div aria-label="Fila de mensagens" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 650, color: 'var(--lk-fg-2)' }}>Fila ({queuedMessages.length})</div>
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
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {attachments.map((attachment) =>
                isReviewCommentAttachment(attachment) ? (
                  <ReviewCommentAttachmentCard key={attachment.id} attachment={attachment} onRemove={() => removeAttachment(attachment.id)} />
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
          {acpProvider && acpAgentId && (
            <div style={{ marginBottom: 6 }}>
              <AcpOptionsBar
                agentId={acpAgentId}
                acpProvider={acpProvider}
                discovery={acpDiscovery}
                warmStatus={acpWarmStatus}
                onRefresh={() => onAcpRefresh?.()}
              />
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
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            style={{
              width: '100%',
              padding: '4px 6px',
              border: 0,
              background: 'transparent',
              outline: 'none',
              resize: 'none',
              minHeight: TEXTAREA_MIN_HEIGHT_PX,
              overflowY: 'hidden',
              fontSize: 13.5,
              lineHeight: 1.5,
              color: 'var(--lk-fg)',
              fontFamily: 'inherit',
            }}
            aria-label="Mensagem"
          />
          {workspaceControl && <div style={{ marginTop: 4, marginBottom: 6 }}>{workspaceControl}</div>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, position: 'relative', flexWrap: 'wrap' }}>
            <AttachmentPicker disabled={disabled} onAttachmentsSelected={handleAttachmentsSelected} projectId={projectId} />
            <div style={{ flex: 1 }} />
            {generating && onStop && (
              <Button variant="ghost" size="sm" onClick={() => void onStop()} leftIcon={<Icon name="Stop" size="sm" />} aria-label="Interromper geração">
                Interromper
              </Button>
            )}
            {generating && onActivity && (
              <Button variant="ghost" size="sm" onClick={onActivity} leftIcon={<Icon name="Activity" size="sm" />} aria-label="Ver atividade em tempo real">
                Atividade
              </Button>
            )}
            {showAgentPicker && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <AgentPicker agents={agents} value={selectedAgentId} onChange={(agentId) => onAgentChange?.(agentId)} disabled={false} compact />
              </div>
            )}
            <Button variant="primary" size="sm" onClick={() => void handleSubmit(generating ? 'queue' : 'send')} disabled={!canSend} aria-label={generating ? 'Adicionar à fila' : 'Enviar'} title={generating ? 'Adicionar à fila' : 'Enviar'} style={{ minHeight: 44, minWidth: 44, padding: '0 12px', borderRadius: 999, justifyContent: 'center', gap: 6 }}>
              <Icon name="Send" size="sm" />
              {generating ? `Fila${queuedCount > 0 ? ` (${queuedCount})` : ''}` : null}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
