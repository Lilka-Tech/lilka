import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { MessagePart, SubagentState, ToolCallState } from '../../../hooks/useAgentChat';
import { CopyButton } from './CopyButton';
import { CodeBlock } from './CodeBlock';
import { ThinkingBlock } from './ThinkingBlock';
import { SubagentBlock } from './SubagentBlock';
import { ToolCallBlock } from './ToolCallBlock';
import type { NavigateTarget } from './ToolCallBlock';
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

/** Detect file/URL attachments in user text */
function parseAttachments(text: string): { cleanText: string; attachments: string[] } {
  const urlRegex = /https?:\/\/[^\s]+/g;
  const fileRegex = /(?:\/[\w.-]+)+\.\w+/g;
  const attachments: string[] = [];
  let cleanText = text;

  for (const match of text.matchAll(urlRegex)) {
    attachments.push(match[0]);
  }
  for (const match of text.matchAll(fileRegex)) {
    if (!match[0].startsWith('http')) attachments.push(match[0]);
  }

  if (attachments.length > 0) {
    cleanText = text;
    for (const a of attachments) {
      cleanText = cleanText.replace(a, '').trim();
    }
  }

  return { cleanText: cleanText || text, attachments };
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
}) => {
  const isUser = role === 'user';
  const hasSubagents = subagents && subagents.size > 0;

  if (isUser) {
    const { cleanText, attachments } = parseAttachments(content);
    return (
      <div className="lilka-msg lilka-msg--user">
        <div className="msg-user-content">
          <span className="msg-user-text">{cleanText}</span>
          {attachments.length > 0 && (
            <div className="msg-attachments">
              {attachments.map((a) => (
                <span key={a} className="msg-attachment">{a}</span>
              ))}
            </div>
          )}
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
            case 'tool-call':
              return <ToolCallBlock key={`t-${i}`} tc={part.toolCall} onNavigate={onNavigate} />;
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
      {hasToolCalls && toolCalls.map((tc, i) => (
        <ToolCallBlock key={`${tc.toolName}-${i}`} tc={tc} onNavigate={onNavigate} />
      ))}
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
