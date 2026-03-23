import type React from 'react';

export type ChatThreadProps = Record<keyof any, never>;

export const ChatThread: React.FC<ChatThreadProps> = () => {
  return <div>ChatThread Component</div>;
};
