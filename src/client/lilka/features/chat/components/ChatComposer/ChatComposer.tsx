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

export interface ChatComposerProps {
  onSend: (text: string, attachments: ChatComposerAttachment[]) => void | Promise<void>;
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

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || isSubmitting) return;
    const submittedText = text;
    const submittedAttachments = attachments;
    setIsSubmitting(true);
    handleTextChange('');
    handleAttachmentsChange([]);
    try {
      const submission = buildComposerSubmission(trimmed, submittedAttachments);
      await onSend(submission.text, submission.attachments);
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
      void handleSubmit();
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
            {showAgentPicker && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <AgentPicker agents={agents} value={selectedAgentId} onChange={(agentId) => onAgentChange?.(agentId)} disabled={false} compact />
              </div>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={!canSend}
              aria-label="Enviar"
              title="Enviar"
              style={{ minHeight: 44, minWidth: 44, width: 44, padding: 0, borderRadius: 999, justifyContent: 'center' }}
            >
              <Icon name="Send" size="sm" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
