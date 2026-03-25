import type React from 'react';
import type { StreamChunk } from '../../../utils/stream-parser';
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
  const isUser = role === 'user';
  const hasChunks = chunks && chunks.length > 0;

  return (
    <div className={`lilka-chat-message ${isUser ? 'user-msg' : 'assistant-msg'}`}>
      <div className="chat-bubble">
        {hasChunks ? (
          <ChatResponse chunks={chunks} />
        ) : (
          <Typography variant="body" className="chat-bubble-text">
            {content}
          </Typography>
        )}
      </div>
    </div>
  );
};
