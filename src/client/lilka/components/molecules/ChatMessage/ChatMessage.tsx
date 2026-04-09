import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { MessagePart, SubagentState, ToolCallState } from '../../../types';
import type { PendingApproval } from '../../../hooks/useStreamEventHandler';
import { CopyButton } from './CopyButton';
import { CodeBlock } from './CodeBlock';
import { ThinkingBlock } from './ThinkingBlock';
import { SubagentBlock } from './SubagentBlock';
import { ToolCallBlock } from './ToolCallBlock';
import type { NavigateTarget } from './ToolCallBlock';
import { FileAttachmentChip } from '../../atoms/FileAttachmentChip/FileAttachmentChip';
import './ChatMessage.css';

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

export const TypingIndicator: React.FC = () => (
  <div className="lilka-msg lilka-msg--typing">
    <div className="typing-indicator">
      <span className="typing-dot" />
      <span className="typing-dot" />
      <span className="typing-dot" />
    </div>
  </div>
);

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
      <div className="lilka-msg lilka-msg--user">
        <div className="msg-user-content">
          {files.length > 0 && (
            <div className="msg-attachments">
              {files.map((f, i) => (
                <FileAttachmentChip
                  key={`${f.path}-${i}`}
                  name={f.name}
                  extension={f.extension}
                />
              ))}
            </div>
          )}
          {cleanText && <span className="msg-user-text">{cleanText}</span>}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="lilka-msg lilka-msg--assistant lilka-msg--error">
        <div className="msg-error-block">
          <span className="msg-error-icon">&#9888;</span>
          <div className="msg-error-text">{content}</div>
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
      <div className="lilka-msg lilka-msg--assistant">
        {parts.map((part, i) => {
          switch (part.type) {
            case 'reasoning':
              return <ThinkingBlock key={`r-${i}`} text={part.text} isActive={part.isActive} />;
            case 'tool-call': {
              const matchingApproval = pendingApprovals?.find(
                (a) => a.toolName === part.toolCall.toolName && part.toolCall.status === 'calling',
              );
              return (
                <ToolCallBlock
                  key={`t-${i}`}
                  tc={part.toolCall}
                  onNavigate={onNavigate}
                  pendingApproval={matchingApproval}
                  onRespondApproval={onRespondApproval}
                />
              );
            }
            case 'text':
              return part.text ? (
                <div key={`x-${i}`} className="msg-markdown">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as any }}>
                    {part.text}
                  </ReactMarkdown>
                </div>
              ) : null;
            case 'subagents':
              return (
                <div key={`s-${i}`} className="subagents-container">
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
          <div className="subagents-container">
            {Array.from(subagents.values()).map((subagent) => (
              <SubagentBlock key={subagent.id} subagent={subagent} />
            ))}
          </div>
        )}
        {isStreaming && <span className="streaming-cursor" />}
        {fullText && !isStreaming && <CopyButton text={fullText} />}
      </div>
    );
  }

  // Legacy fallback (messages loaded from history without parts)
  const hasToolCalls = toolCalls && toolCalls.length > 0;
  return (
    <div className="lilka-msg lilka-msg--assistant">
      {reasoning && <ThinkingBlock text={reasoning} isActive={!!isReasoning} />}
      {hasToolCalls && toolCalls.map((tc, i) => {
        const matchingApproval = pendingApprovals?.find(
          (a) => a.toolName === tc.toolName && tc.status === 'calling',
        );
        return (
          <ToolCallBlock
            key={`${tc.toolName}-${i}`}
            tc={tc}
            onNavigate={onNavigate}
            pendingApproval={matchingApproval}
            onRespondApproval={onRespondApproval}
          />
        );
      })}
      {content ? (
        <div className="msg-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: CodeBlock as any }}>
            {content}
          </ReactMarkdown>
        </div>
      ) : null}
      {hasSubagents && (
        <div className="subagents-container">
          {Array.from(subagents.values()).map((subagent) => (
            <SubagentBlock key={subagent.id} subagent={subagent} />
          ))}
        </div>
      )}
      {isStreaming && <span className="streaming-cursor" />}
      {content?.trim() && !isStreaming && <CopyButton text={content} />}
    </div>
  );
};
