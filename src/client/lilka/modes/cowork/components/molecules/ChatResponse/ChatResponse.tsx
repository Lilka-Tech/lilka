import type { TextStreamPart, ToolSet } from 'ai';
import type React from 'react';
import './ChatResponse.css';

type StreamChunk = TextStreamPart<ToolSet>;

interface ChatResponseProps {
  chunks: StreamChunk[];
}

const getChunkContent = (chunk: StreamChunk): { text: string; isCollapsed?: boolean } => {
  switch (chunk.type) {
    case 'text-delta':
      return { text: chunk.text };
    case 'reasoning-delta':
      return { text: chunk.text };
    case 'tool-input-delta':
      return { text: chunk.delta };
    case 'tool-call':
      return { text: `> tool: ${chunk.toolName}` };
    case 'tool-result':
      return {
        text:
          typeof chunk.output === 'string' ? chunk.output : JSON.stringify(chunk.output, null, 2),
      };
    case 'tool-error':
      return {
        text: typeof chunk.error === 'string' ? chunk.error : JSON.stringify(chunk.error, null, 2),
      };
    case 'source': {
      const source = chunk as unknown as {
        sourceType: string;
        url?: string;
        title?: string;
        filename?: string;
      };
      if (source.sourceType === 'url') {
        return { text: `source: ${source.url}` };
      }
      return { text: `source: ${source.title ?? source.filename ?? 'unknown'}` };
    }
    case 'file': {
      const file = chunk as unknown as { filename?: string; content?: string };
      return { text: `file: ${file.filename ?? 'unknown'}` };
    }
    case 'reasoning-start':
      return { text: 'thinking...' };
    case 'reasoning-end':
      return { text: '' };
    case 'text-start':
      return { text: '' };
    case 'text-end':
      return { text: '' };
    case 'tool-input-start':
      return { text: `> ${chunk.toolName}`, isCollapsed: true };
    case 'tool-input-end':
      return { text: '' };
    case 'tool-output-denied':
      return { text: 'output denied' };
    case 'tool-approval-request':
      return { text: `approval required: ${chunk.toolCall.toolName}` };
    case 'start-step':
      return { text: 'starting step...' };
    case 'finish-step':
      return { text: 'step complete' };
    case 'start':
      return { text: 'starting...' };
    case 'finish':
      return { text: 'done' };
    case 'abort':
      return { text: `aborted: ${chunk.reason ?? 'unknown reason'}` };
    case 'error':
      return { text: String(chunk.error) };
    case 'raw':
      return { text: JSON.stringify(chunk.rawValue, null, 2) };
    default:
      return { text: '' };
  }
};

const getChunkClass = (chunk: StreamChunk): string => {
  switch (chunk.type) {
    case 'text-delta':
      return 'chunk-text';
    case 'reasoning-start':
      return 'chunk-reasoning-start';
    case 'reasoning-delta':
      return 'chunk-reasoning-delta';
    case 'reasoning-end':
      return 'chunk-reasoning-end';
    case 'tool-input-start':
      return 'chunk-tool-input-start';
    case 'tool-input-delta':
      return 'chunk-tool-input-delta';
    case 'tool-input-end':
      return 'chunk-tool-input-end';
    case 'tool-call':
      return 'chunk-tool-call';
    case 'tool-result':
      return 'chunk-tool-result';
    case 'tool-error':
      return 'chunk-tool-error';
    case 'tool-output-denied':
      return 'chunk-tool-denied';
    case 'tool-approval-request':
      return 'chunk-tool-approval';
    case 'source':
      return 'chunk-source';
    case 'file':
      return 'chunk-file';
    case 'error':
      return 'chunk-error';
    case 'start-step':
    case 'finish-step':
      return 'chunk-step';
    case 'start':
    case 'finish':
      return 'chunk-stream';
    case 'abort':
      return 'chunk-abort';
    case 'raw':
      return 'chunk-raw';
    default:
      return '';
  }
};

export const ChatResponse: React.FC<ChatResponseProps> = ({ chunks }) => {
  return (
    <div className="chat-response">
      {chunks.map((chunk, index) => {
        const { text, isCollapsed } = getChunkContent(chunk);
        const className = getChunkClass(chunk);

        if (!text && chunk.type !== 'reasoning-delta' && chunk.type !== 'text-delta') {
          return null;
        }

        const chunkKey = `${chunk.type}-${(chunk as { id?: string }).id ?? ''}-${index}`;
        return (
          <span
            key={chunkKey}
            className={`response-chunk ${className} ${isCollapsed ? 'collapsed' : ''}`}
          >
            {text}
          </span>
        );
      })}
    </div>
  );
};
