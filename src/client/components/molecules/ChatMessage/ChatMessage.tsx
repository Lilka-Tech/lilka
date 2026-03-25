import { useState } from 'react';
import type React from 'react';
import type { SubagentState } from '../../../hooks/useAgentChat';
import type { StreamChunk } from '../../../utils/stream-parser';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatResponse } from '../ChatResponse';
import './ChatMessage.css';

export interface ChatMessageProps {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
  chunks?: StreamChunk[];
  isError?: boolean;
  subagents?: Map<string, SubagentState>;
}

const SubagentBlock: React.FC<{ subagent: SubagentState }> = ({ subagent }) => {
  const [collapsed, setCollapsed] = useState(false);
  const statusIcon = subagent.status === 'running' ? '...' : subagent.status === 'done' ? 'OK' : '!';

  return (
    <div className={`subagent-block subagent-depth-${subagent.depth}`}>
      <button
        type="button"
        className="subagent-header"
        onClick={() => setCollapsed(!collapsed)}
      >
        <span className="subagent-status">[{statusIcon}]</span>
        <span className="subagent-role">{subagent.role}</span>
        <span className="subagent-toggle">{collapsed ? '+' : '-'}</span>
      </button>
      {!collapsed && (
        <div className="subagent-body">
          <Typography variant="body" className="subagent-text">
            {subagent.text || '...'}
          </Typography>
        </div>
      )}
    </div>
  );
};

export const ChatMessage: React.FC<ChatMessageProps> = ({ role, content, chunks, isError, subagents }) => {
  const isUser = role === 'user';
  const hasChunks = chunks && chunks.length > 0;
  const hasSubagents = subagents && subagents.size > 0;

  return (
    <div
      className={`lilka-chat-message ${isUser ? 'user-msg' : 'assistant-msg'} ${isError ? 'error-msg' : ''}`}
    >
      <div className={`chat-bubble ${isError ? 'chat-bubble--error' : ''}`}>
        {hasChunks ? (
          <ChatResponse chunks={chunks} />
        ) : (
          <Typography variant="body" className="chat-bubble-text">
            {content}
          </Typography>
        )}
        {hasSubagents && (
          <div className="subagents-container">
            {Array.from(subagents.values()).map((subagent) => (
              <SubagentBlock key={subagent.id} subagent={subagent} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
