import type { MessagePart, SubagentState, ToolCallState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/client/lilka/lib/utils';
import { FileAttachmentChip } from '../../molecules/FileAttachmentChip';
import { CodeBlock } from './CodeBlock';
import { CopyButton } from './CopyButton';
import { ErrorBlock } from './ErrorBlock';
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
  agentName?: string;
  agentInput?: string;
}

const AGENT_IO_LABEL_CLS = 'mb-0.5 text-[0.65rem] uppercase tracking-wide';
const AGENT_IO_BLOCK_BASE = 'flex flex-col gap-[var(--spacing-1)] rounded-sm border px-[var(--spacing-3)] py-[var(--spacing-2)]';
const AGENT_IO_BLOCK_INPUT =
  'border-[color-mix(in_srgb,hsl(var(--accent))_24%,transparent)] bg-[color-mix(in_srgb,hsl(var(--accent))_8%,var(--surface-container-low))]';
const AGENT_IO_BLOCK_OUTPUT =
  'border-[color-mix(in_srgb,var(--success)_24%,transparent)] bg-[color-mix(in_srgb,var(--success)_8%,var(--surface-container-low))]';
const AGENT_IO_BLOCK_NEUTRAL = 'border-[var(--outline-variant)] bg-[var(--surface-container-low)]';
const AGENT_IO_TEXT_CLS = 'max-h-[160px] overflow-y-auto whitespace-pre-wrap text-sm leading-[1.45] text-[var(--on-surface)]';
const AGENT_CONTAINER_CLS =
  'flex flex-col gap-[var(--spacing-2)] rounded-sm border border-[var(--outline-variant)] bg-[var(--surface-container)] px-[var(--spacing-3)] py-[var(--spacing-2)]';
const AGENT_HEADER_CLS = 'text-[0.65rem] font-semibold uppercase tracking-[0.06em] text-[var(--on-surface-variant)]';

const MSG_ROW_BASE = 'group relative grid w-full grid-cols-[16px_1fr] gap-3 py-4 leading-[1.7]';
const MSG_DOT_BASE = 'mt-[9px] h-2 w-2 rounded-full';
const MSG_ASSISTANT_BASE = MSG_ROW_BASE;
const MSG_USER_BASE = MSG_ROW_BASE;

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
  agentName,
  agentInput,
}) => {
  const isUser = role === 'user';
  const hasSubagents = subagents && subagents.size > 0;
  const hasAgentContainer = !isUser && !isError && (!!agentName || !!agentInput);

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
        <div className="flex min-w-0 flex-col gap-2">
          <ErrorBlock message={content} />
        </div>
      </div>
    );
  }

  if (parts && parts.length > 0) {
    const fullText = parts
      .filter((p): p is MessagePart & { type: 'text' } => p.type === 'text')
      .map((p) => p.text)
      .join('\n')
      .trim();

    const renderPartsChronologically = (includeText: boolean) =>
      parts.map((part, i) => {
        const partKey = getMessagePartKey(part, i);
        switch (part.type) {
          case 'reasoning':
            return <ThinkingBlock key={partKey} text={part.text} isActive={part.isActive} />;
          case 'tool-call':
            return <ToolCallBlock key={partKey} tc={part.toolCall} onNavigate={onNavigate} />;
          case 'text':
            if (!includeText) return null;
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
      });

    const assistantBodyInner = (
      <>
        {hasAgentContainer && agentName && (
          <div className="flex items-center gap-[var(--spacing-2)]">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span className={AGENT_HEADER_CLS}>{agentName}</span>
          </div>
        )}
        {hasAgentContainer && agentInput && (
          <div className={cn(AGENT_IO_BLOCK_BASE, AGENT_IO_BLOCK_INPUT)}>
            <div className={cn(AGENT_IO_LABEL_CLS, 'text-accent')}>Input</div>
            <div className={AGENT_IO_TEXT_CLS}>{agentInput}</div>
          </div>
        )}
        {renderPartsChronologically(!hasAgentContainer)}
        {hasAgentContainer && fullText && (
          <div className={cn(AGENT_IO_BLOCK_BASE, isStreaming ? AGENT_IO_BLOCK_NEUTRAL : AGENT_IO_BLOCK_OUTPUT)}>
            <div className={cn(AGENT_IO_LABEL_CLS, isStreaming ? 'text-[var(--on-surface-variant)]' : 'text-[var(--success)]')}>Output</div>
            <div className={MSG_MARKDOWN}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as Components['code'] }}>
                {fullText}
              </ReactMarkdown>
            </div>
          </div>
        )}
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
      </>
    );

    return (
      <div className={MSG_ASSISTANT_BASE}>
        <span className={cn(MSG_DOT_BASE, 'bg-accent')} aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-2">
          {hasAgentContainer ? <div className={AGENT_CONTAINER_CLS}>{assistantBodyInner}</div> : assistantBodyInner}
        </div>
        {fullText && !isStreaming && (
          <div
            className={cn(
              'absolute right-1 top-3',
              'opacity-100 transition-opacity duration-150 ease-out',
              'md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100',
            )}
          >
            <CopyButton text={fullText} />
          </div>
        )}
      </div>
    );
  }

  const hasToolCalls = toolCalls && toolCalls.length > 0;
  const legacyBody = (
    <>
      {hasAgentContainer && agentName && (
        <div className="flex items-center gap-[var(--spacing-2)]">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
          <span className={AGENT_HEADER_CLS}>{agentName}</span>
        </div>
      )}
      {hasAgentContainer && agentInput && (
        <div className={cn(AGENT_IO_BLOCK_BASE, AGENT_IO_BLOCK_INPUT)}>
          <div className={cn(AGENT_IO_LABEL_CLS, 'text-accent')}>Input</div>
          <div className={AGENT_IO_TEXT_CLS}>{agentInput}</div>
        </div>
      )}
      {reasoning && <ThinkingBlock text={reasoning} isActive={!!isReasoning} />}
      {hasToolCalls &&
        toolCalls.map((tc, i) => {
          const tcKey = `${tc.toolName}:${JSON.stringify(tc.args ?? '')}:${i}`;
          return <ToolCallBlock key={tcKey} tc={tc} onNavigate={onNavigate} />;
        })}
      {hasAgentContainer
        ? content && (
            <div className={cn(AGENT_IO_BLOCK_BASE, isStreaming ? AGENT_IO_BLOCK_NEUTRAL : AGENT_IO_BLOCK_OUTPUT)}>
              <div className={cn(AGENT_IO_LABEL_CLS, isStreaming ? 'text-[var(--on-surface-variant)]' : 'text-[var(--success)]')}>Output</div>
              <div className={MSG_MARKDOWN}>
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as Components['code'] }}>
                  {content}
                </ReactMarkdown>
              </div>
            </div>
          )
        : content && (
            <div className={MSG_MARKDOWN}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as Components['code'] }}>
                {content}
              </ReactMarkdown>
            </div>
          )}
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
    </>
  );

  return (
    <div className={MSG_ASSISTANT_BASE}>
      <span className={cn(MSG_DOT_BASE, 'bg-accent')} aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-2">{hasAgentContainer ? <div className={AGENT_CONTAINER_CLS}>{legacyBody}</div> : legacyBody}</div>
      {content?.trim() && !isStreaming && (
        <div
          className={cn(
            'absolute right-1 top-3',
            'opacity-100 transition-opacity duration-150 ease-out',
            'md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100',
          )}
        >
          <CopyButton text={content} />
        </div>
      )}
    </div>
  );
};
