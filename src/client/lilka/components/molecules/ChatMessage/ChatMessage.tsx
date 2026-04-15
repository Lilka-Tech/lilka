import type { PendingApproval } from '@client/lilka/hooks/useStreamEventHandler';
import type { MessagePart, SubagentState, ToolCallState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown from 'react-markdown';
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
const MSG_ASSISTANT_BASE =
  'group relative w-full border-b border-[var(--outline-variant)] py-[var(--spacing-3)] leading-[1.6]';
const MSG_USER_BASE =
  'flex w-full justify-end border-b border-[var(--outline-variant)] py-[var(--spacing-3)] leading-[1.6]';

// msg-markdown typography: scoped prose styling via descendant selectors.
// Uses arbitrary-value selectors because markdown output tags are anonymous.
// Exported so other surfaces (e.g. SkillEditor preview pane) can reuse the
// same typographic treatment for rendered markdown.
export const MSG_MARKDOWN =
  'text-sm text-[var(--on-surface)] ' +
  '[&_p]:my-0 [&_p]:mb-[var(--spacing-2)] [&_p:last-child]:mb-0 ' +
  '[&_h1]:text-[1.25em] [&_h2]:text-[1.15em] [&_h3]:text-[1.05em] ' +
  '[&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold ' +
  '[&_h1]:text-[var(--on-surface)] [&_h2]:text-[var(--on-surface)] [&_h3]:text-[var(--on-surface)] [&_h4]:text-[var(--on-surface)] ' +
  '[&_h1]:my-[var(--spacing-2)] [&_h1]:mt-[var(--spacing-3)] ' +
  '[&_h2]:my-[var(--spacing-2)] [&_h2]:mt-[var(--spacing-3)] ' +
  '[&_h3]:my-[var(--spacing-2)] [&_h3]:mt-[var(--spacing-3)] ' +
  '[&_h4]:my-[var(--spacing-2)] [&_h4]:mt-[var(--spacing-3)] ' +
  '[&_ul]:my-[var(--spacing-2)] [&_ul]:pl-[var(--spacing-5)] ' +
  '[&_ol]:my-[var(--spacing-2)] [&_ol]:pl-[var(--spacing-5)] ' +
  '[&_li]:mb-[var(--spacing-1)] ' +
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--on-surface-variant)] [&_blockquote]:pl-[var(--spacing-3)] [&_blockquote]:my-[var(--spacing-2)] [&_blockquote]:text-[var(--on-surface-variant)] [&_blockquote]:opacity-90 ' +
  '[&_table]:border-collapse [&_table]:my-[var(--spacing-2)] [&_table]:text-sm [&_table]:w-full ' +
  '[&_th]:border [&_th]:border-[var(--outline-variant)] [&_th]:px-[var(--spacing-2)] [&_th]:py-[var(--spacing-1)] [&_th]:text-left [&_th]:bg-[var(--surface-container-low)] [&_th]:font-semibold [&_th]:text-[var(--on-surface)] ' +
  '[&_td]:border [&_td]:border-[var(--outline-variant)] [&_td]:px-[var(--spacing-2)] [&_td]:py-[var(--spacing-1)] [&_td]:text-left ' +
  '[&_strong]:font-semibold [&_strong]:text-[var(--on-surface)] ' +
  '[&_em]:italic [&_em]:text-[var(--on-surface-variant)] ' +
  '[&_a]:text-primary [&_a]:no-underline hover:[&_a]:underline ' +
  '[&_hr]:border-0 [&_hr]:border-t [&_hr]:border-[var(--outline-variant)] [&_hr]:my-[var(--spacing-4)]';

export const TypingIndicator: React.FC = () => (
  <div className="w-full border-b border-[var(--outline-variant)] py-[var(--spacing-3)] leading-[1.6]">
    <div className="flex items-center gap-1 py-[var(--spacing-2)]">
      <span className="h-[6px] w-[6px] rounded-full bg-primary opacity-40 motion-safe:animate-typing-bounce [animation-delay:0s]" />
      <span className="h-[6px] w-[6px] rounded-full bg-primary opacity-40 motion-safe:animate-typing-bounce [animation-delay:0.16s]" />
      <span className="h-[6px] w-[6px] rounded-full bg-primary opacity-40 motion-safe:animate-typing-bounce [animation-delay:0.32s]" />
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
        <div className="flex max-w-[80%] flex-col items-end gap-[var(--spacing-1)]">
          {files.length > 0 && (
            <div className="flex flex-wrap justify-end gap-[var(--spacing-1)]">
              {files.map((f) => (
                <FileAttachmentChip key={f.path} name={f.name} extension={f.extension} />
              ))}
            </div>
          )}
          {cleanText && (
            <span
              className={cn(
                'text-sm text-right text-[var(--on-surface)] bg-[var(--surface-container-high)] border border-[var(--tint-white-soft)]',
                'px-[var(--spacing-3)] py-[var(--spacing-2)]',
                'rounded-[var(--radius-lg)] rounded-br-[var(--radius-sm)]',
                '[white-space:pre-wrap] [word-break:break-word]',
              )}
            >
              {cleanText}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className={cn(MSG_ASSISTANT_BASE, 'pl-0')}>
        <div className="flex items-start gap-[var(--spacing-2)] rounded-[var(--radius-md)] border border-[var(--error-soft-border)] bg-[var(--error-soft-bg)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
          <span className="mt-px flex-shrink-0 text-[var(--error)]">&#9888;</span>
          <div className="text-sm leading-[1.5] text-[var(--error)]">{content}</div>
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
        {parts.map((part, i) => {
          const partKey = getMessagePartKey(part, i);
          switch (part.type) {
            case 'reasoning':
              return <ThinkingBlock key={partKey} text={part.text} isActive={part.isActive} />;
            case 'tool-call': {
              const matchingApproval = pendingApprovals?.find(
                (a) => a.toolName === part.toolCall.toolName && part.toolCall.status === 'calling',
              );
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
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{ code: CodeBlock as any }}
                  >
                    {part.text}
                  </ReactMarkdown>
                </div>
              ) : null;
            case 'subagents':
              return (
                <div
                  key={partKey}
                  className="mt-[var(--spacing-3)] flex flex-col gap-[var(--spacing-2)]"
                >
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
          <div className="mt-[var(--spacing-3)] flex flex-col gap-[var(--spacing-2)]">
            {Array.from(subagents.values()).map((subagent) => (
              <SubagentBlock key={subagent.id} subagent={subagent} />
            ))}
          </div>
        )}
        {isStreaming && (
          <span className="ml-0.5 inline-block h-[14px] w-[6px] rounded-[1px] bg-primary align-text-bottom motion-safe:animate-cursor-blink motion-reduce:opacity-60" />
        )}
        {fullText && !isStreaming && <CopyButton text={fullText} />}
      </div>
    );
  }

  // Legacy fallback (messages loaded from history without parts)
  const hasToolCalls = toolCalls && toolCalls.length > 0;
  return (
    <div className={MSG_ASSISTANT_BASE}>
      {reasoning && <ThinkingBlock text={reasoning} isActive={!!isReasoning} />}
      {hasToolCalls &&
        toolCalls.map((tc, i) => {
          const matchingApproval = pendingApprovals?.find(
            (a) => a.toolName === tc.toolName && tc.status === 'calling',
          );
          const tcKey = `${tc.toolName}:${JSON.stringify(tc.args ?? '')}:${i}`;
          return (
            <ToolCallBlock
              key={tcKey}
              tc={tc}
              onNavigate={onNavigate}
              pendingApproval={matchingApproval}
              onRespondApproval={onRespondApproval}
            />
          );
        })}
      {content ? (
        <div className={MSG_MARKDOWN}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as any }}>
            {content}
          </ReactMarkdown>
        </div>
      ) : null}
      {hasSubagents && (
        <div className="mt-[var(--spacing-3)] flex flex-col gap-[var(--spacing-2)]">
          {Array.from(subagents.values()).map((subagent) => (
            <SubagentBlock key={subagent.id} subagent={subagent} />
          ))}
        </div>
      )}
      {isStreaming && (
        <span className="ml-0.5 inline-block h-[14px] w-[6px] rounded-[1px] bg-primary align-text-bottom motion-safe:animate-cursor-blink motion-reduce:opacity-60" />
      )}
      {content?.trim() && !isStreaming && <CopyButton text={content} />}
    </div>
  );
};
