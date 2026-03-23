import type React from 'react';
import type { StreamChunk } from '../../../utils/stream-parser';
import { Avatar } from '../../atoms/Avatar/Avatar';
import { Typography } from '../../atoms/Typography/Typography';
import { ChatResponse } from '../ChatResponse';
import './ChatMessage.css';

export interface ChatMessageProps {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
  chunks?: StreamChunk[];
}

export const ChatMessage: React.FC<ChatMessageProps> = ({ role, content, chunks }) => {
  const isAssistant = role === 'assistant';

  const hasChunks = chunks && chunks.length > 0;

  return (
    <div className={`lilka-chat-message ${isAssistant ? 'agent-msg' : 'user-msg'}`}>
      <Avatar isMascot={isAssistant} initials={isAssistant ? 'L' : 'U'} size="sm" />
      <div className="chat-bubble">
        {hasChunks ? (
          <ChatResponse chunks={chunks} />
        ) : (
          <Typography
            variant="body"
            color={isAssistant ? 'surface' : 'surface-variant'}
            className={isAssistant ? 'agent-text' : 'user-text'}
          >
            {content}
          </Typography>
        )}
      </div>
    </div>
  );
};
