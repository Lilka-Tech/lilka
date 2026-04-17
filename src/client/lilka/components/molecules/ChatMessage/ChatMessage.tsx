import type { PendingApproval } from '@client/lilka/hooks/useStreamEventHandler';
import type { MessagePart, SubagentState, ToolCallState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/client/lilka/lib/utils';
import { FileAttachmentChip } from '../../molecules/FileAttachmentChip';
import { CodeBlock } from './CodeBlock';
import { CopyButton } from './CopyButton';
import { SubagentBlock } from './SubagentBlock';
import { ThinkingBlock } from './ThinkingBlock';
import type { NavigateTarget } from './ToolCallBlock';
import { ToolCallBlock } from './ToolCallBlock';

export interface ChatMessageProps {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
  isError?: boolean;
  reasoning?: string;
  isReasoning?: boolean;
  toolCalls?: ToolCallState[];
  subagents?: Map<string, SubagentState>;
  parts?: MessagePart[];
  isStreaming?: boolean;
  onNavigate?: (target: NavigateTarget) => void;
  pendingApprovals?: PendingApproval[];
  onRespondApproval?: (requestId: string, approved: boolean) => void;
}

// === Shared class constants ===
// Role-indicator column layout: tiny dot (left) + message body (right).
// No bubbles — the dot signals the speaker.
const MSG_ROW_BASE = 'group relative grid w-full grid-cols-[16px_1fr] gap-3 py-4 leading-[1.7]';
const MSG_DOT_BASE = 'mt-[9px] h-2 w-2 rounded-full';
const MSG_ASSISTANT_BASE = MSG_ROW_BASE;
const MSG_USER_BASE = MSG_ROW_BASE;

// msg-markdown typography: scoped prose styling via descendant selectors.
// Uses arbitrary-value selectors because markdown output tags are anonymous.
// Exported so other surfaces (e.g. SkillEditor preview pane) can reuse the
// same typographic treatment for rendered markdown.
export const MSG_MARKDOWN =
  'text-sm leading-[1.7] text-fg ' +
  '[&_p]:my-0 [&_p]:mb-2 [&_p:last-child]:mb-0 ' +
  '[&_h1]:font-display [&_h2]:font-display [&_h3]:font-display ' +
  '[&_h1]:text-[1.5em] [&_h2]:text-[1.25em] [&_h3]:text-[1.1em] ' +
  '[&_h1]:font-normal [&_h2]:font-normal [&_h3]:font-normal [&_h4]:font-semibold ' +
  '[&_h1]:text-fg [&_h2]:text-fg [&_h3]:text-fg [&_h4]:text-fg ' +
  '[&_h1]:tracking-tight [&_h2]:tracking-tight [&_h3]:tracking-tight ' +
  '[&_h1]:my-2 [&_h1]:mt-3 ' +
  '[&_h2]:my-2 [&_h2]:mt-3 ' +
  '[&_h3]:my-2 [&_h3]:mt-3 ' +
  '[&_h4]:my-2 [&_h4]:mt-3 ' +
  '[&_ul]:my-2 [&_ul]:pl-5 ' +
  '[&_ol]:my-2 [&_ol]:pl-5 ' +
  '[&_li]:mb-1 ' +
  '[&_blockquote]:border-l-2 [&_blockquote]:border-accent [&_blockquote]:pl-3 [&_blockquote]:my-2 [&_blockquote]:font-editorial [&_blockquote]:text-fg-muted ' +
  '[&_table]:border-collapse [&_table]:my-2 [&_table]:text-sm [&_table]:w-full ' +
  '[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:bg-surface [&_th]:font-semibold [&_th]:text-fg ' +
  '[&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_td]:text-left ' +
  '[&_strong]:font-semibold [&_strong]:text-fg ' +
  '[&_em]:italic [&_em]:text-fg-muted ' +
  '[&_a]:text-accent [&_a]:no-underline hover:[&_a]:underline ' +
  '[&_hr]:border-0 [&_hr]:border-t [&_hr]:border-border [&_hr]:my-4 ' +
  '[&_code]:font-mono [&_code]:text-sm [&_code]:bg-surface-raised [&_code]:border [&_code]:border-border [&_code]:rounded-sm [&_code]:px-1 [&_code]:py-[1px] ' +
  '[&_pre]:font-mono [&_pre]:text-sm [&_pre]:bg-surface-raised [&_pre]:border [&_pre]:border-border [&_pre]:rounded-md [&_pre]:p-3 [&_pre]:overflow-x-auto ' +
  '[&_pre_code]:bg-transparent [&_pre_code]:border-0 [&_pre_code]:p-0';

export const TypingIndicator: React.FC = () => (
  <div className={MSG_ROW_BASE}>
    <span className={cn(MSG_DOT_BASE, 'bg-accent motion-safe:animate-cursor-blink')} aria-hidden="true" />
    <div className="flex items-center gap-1 py-2">
      <span className="h-[5px] w-[5px] rounded-full bg-accent opacity-60 motion-safe:animate-typing-bounce [animation-delay:0s]" />
      <span className="h-[5px] w-[5px] rounded-full bg-accent opacity-60 motion-safe:animate-typing-bounce [animation-delay:0.16s]" />
      <span className="h-[5px] w-[5px] rounded-full bg-accent opacity-60 motion-safe:animate-typing-bounce [animation-delay:0.32s]" />
    </div>
  </div>
);

/**
 * Derive a stable-ish key for a MessagePart.
 * Parts have no persistent id; we combine type + a content hint + position so
 * the resulting key has non-index content (required by noArrayIndexKey).
 */
function getMessagePartKey(part: MessagePart, index: number): string {
  switch (part.type) {
    case 'reasoning':
    case 'text':
      return `${part.type}:${part.text.slice(0, 32)}:${index}`;
    case 'tool-call':
      return `tool:${part.toolCall.toolName}:${index}`;
    case 'subagents': {
      const firstId = part.subagents.values().next().value?.id ?? 'none';
      return `subagents:${firstId}:${index}`;
    }
    default:
      return `unknown:${index}`;
  }
}

/** Extract [arquivo: name] (path) patterns from user text */
function parseFileAttachments(text: string): {
  cleanText: string;
  files: Array<{ name: string; path: string; extension: string }>;
} {
  const pattern = /\[arquivo:\s*(.+?)\]\s*\((.+?)\)/g;
  const files: Array<{ name: string; path: string; extension: string }> = [];
  let cleanText = text;

  for (const match of text.matchAll(pattern)) {
    const name = match[1];
    const path = match[2];
    const extension = path.split('.').pop()?.toLowerCase() ?? '';
    files.push({ name, path, extension });
    cleanText = cleanText.replace(match[0], '');
  }

  cleanText = cleanText.trim();
  return { cleanText, files };
}

export const ChatMessage: React.FC<ChatMessageProps> = ({
  role,
  content,
  isError,
  reasoning,
  isReasoning,
  toolCalls,
  subagents,
  parts,
  isStreaming,
  onNavigate,
  pendingApprovals,
  onRespondApproval,
}) => {
  const isUser = role === 'user';
  const hasSubagents = subagents && subagents.size > 0;

  if (isUser) {
    const { cleanText, files } = parseFileAttachments(content);
    return (
      <div className={MSG_USER_BASE}>
        <span className={cn(MSG_DOT_BASE, 'bg-secondary')} aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-1">
          {files.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {files.map((f) => (
                <FileAttachmentChip key={f.path} name={f.name} extension={f.extension} />
              ))}
            </div>
          )}
          {cleanText && <div className="text-sm leading-[1.7] text-fg [white-space:pre-wrap] [word-break:break-word]">{cleanText}</div>}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={MSG_ASSISTANT_BASE}>
        <span className={cn(MSG_DOT_BASE, 'bg-[var(--error)]')} aria-hidden="true" />
        <div className="flex items-start gap-2 rounded-md border border-[var(--error-soft-border)] bg-[var(--error-soft-bg)] px-3 py-2">
          <span className="mt-px flex-shrink-0 text-[var(--error)]">&#9888;</span>
          <div className="text-sm leading-[1.6] text-[var(--error)]">{content}</div>
        </div>
      </div>
    );
  }

  // Use chronological parts if available, fallback to legacy rendering
  if (parts && parts.length > 0) {
    const fullText = parts
      .filter((p): p is MessagePart & { type: 'text' } => p.type === 'text')
      .map((p) => p.text)
      .join('\n')
      .trim();

    return (
      <div className={MSG_ASSISTANT_BASE}>
        <span className={cn(MSG_DOT_BASE, 'bg-accent')} aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-2">
          {parts.map((part, i) => {
            const partKey = getMessagePartKey(part, i);
            switch (part.type) {
              case 'reasoning':
                return <ThinkingBlock key={partKey} text={part.text} isActive={part.isActive} />;
              case 'tool-call': {
                const matchingApproval = pendingApprovals?.find((a) => a.toolName === part.toolCall.toolName && part.toolCall.status === 'calling');
                return (
                  <ToolCallBlock
                    key={partKey}
                    tc={part.toolCall}
                    onNavigate={onNavigate}
                    pendingApproval={matchingApproval}
                    onRespondApproval={onRespondApproval}
                  />
                );
              }
              case 'text':
                return part.text ? (
                  <div key={partKey} className={MSG_MARKDOWN}>
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as Components['code'] }}>
                      {part.text}
                    </ReactMarkdown>
                  </div>
                ) : null;
              case 'subagents':
                return (
                  <div key={partKey} className="mt-2 flex flex-col gap-2">
                    {Array.from(part.subagents.values()).map((subagent) => (
                      <SubagentBlock key={subagent.id} subagent={subagent} />
                    ))}
                  </div>
                );
              default:
                return null;
            }
          })}
          {hasSubagents && !parts.some((p) => p.type === 'subagents') && (
            <div className="mt-2 flex flex-col gap-2">
              {Array.from(subagents.values()).map((subagent) => (
                <SubagentBlock key={subagent.id} subagent={subagent} />
              ))}
            </div>
          )}
          {isStreaming && (
            <span className="ml-0.5 inline-block h-[14px] w-[6px] rounded-[1px] bg-accent align-text-bottom motion-safe:animate-cursor-blink motion-reduce:opacity-60" />
          )}
          {fullText && !isStreaming && <CopyButton text={fullText} />}
        </div>
      </div>
    );
  }

  // Legacy fallback (messages loaded from history without parts)
  const hasToolCalls = toolCalls && toolCalls.length > 0;
  return (
    <div className={MSG_ASSISTANT_BASE}>
      <span className={cn(MSG_DOT_BASE, 'bg-accent')} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-2">
        {reasoning && <ThinkingBlock text={reasoning} isActive={!!isReasoning} />}
        {hasToolCalls &&
          toolCalls.map((tc, i) => {
            const matchingApproval = pendingApprovals?.find((a) => a.toolName === tc.toolName && tc.status === 'calling');
            const tcKey = `${tc.toolName}:${JSON.stringify(tc.args ?? '')}:${i}`;
            return <ToolCallBlock key={tcKey} tc={tc} onNavigate={onNavigate} pendingApproval={matchingApproval} onRespondApproval={onRespondApproval} />;
          })}
        {content ? (
          <div className={MSG_MARKDOWN}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as Components['code'] }}>
              {content}
            </ReactMarkdown>
          </div>
        ) : null}
        {hasSubagents && (
          <div className="mt-2 flex flex-col gap-2">
            {Array.from(subagents.values()).map((subagent) => (
              <SubagentBlock key={subagent.id} subagent={subagent} />
            ))}
          </div>
        )}
        {isStreaming && (
          <span className="ml-0.5 inline-block h-[14px] w-[6px] rounded-[1px] bg-accent align-text-bottom motion-safe:animate-cursor-blink motion-reduce:opacity-60" />
        )}
        {content?.trim() && !isStreaming && <CopyButton text={content} />}
      </div>
    </div>
  );
};
