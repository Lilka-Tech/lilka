import { useCallback, useState } from 'react';
import { useAutoScroll } from '@/client/shared/hooks/useAutoScroll';
import { useEditor } from '../../../contexts/EditorContext';
import { useProject } from '../../../contexts/ProjectContext';
import { useAgencyChat } from '../../../hooks/useAgencyChat';
import { AgentPicker } from './AgentPicker';
import './ChatPanel.css';

export function ChatPanel() {
  const [input, setInput] = useState('');
  const { projectRoot } = useProject();
  const { openFiles, activeFilePath } = useEditor();
  const { messages, isStreaming, selectedAgentId, setSelectedAgentId, sendMessage } = useAgencyChat();
  const { containerRef: messagesContainerRef, endRef: messagesEndRef } = useAutoScroll([messages]);

  const handleSend = useCallback(() => {
    if (!input.trim() || !selectedAgentId) return;
    sendMessage(input.trim());
    setInput('');
  }, [input, selectedAgentId, sendMessage]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  return (
    <div className="chat-panel">
      <AgentPicker selectedAgentId={selectedAgentId} onSelect={setSelectedAgentId} />
      <div className="chat-panel__messages" ref={messagesContainerRef}>
        {messages.map((msg, i) => (
          <div key={i} style={{ padding: '8px 12px', borderRadius: '8px', fontSize: '12px', maxWidth: '85%',
            background: msg.role === 'user' ? 'var(--surface-container-highest)' : 'var(--surface-container-lowest)',
            color: msg.isError ? 'var(--error)' : 'var(--on-surface)',
            alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
            {msg.content}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>
      <div className="chat-panel__input-area">
        <textarea className="chat-panel__input" placeholder={selectedAgentId ? 'Ask the agent...' : 'Select an agent first'}
          value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={handleKeyDown}
          disabled={!selectedAgentId || isStreaming} rows={3} />
        <div className="chat-panel__input-actions">
          <span className="chat-panel__context-hint">
            {activeFilePath ? `📎 ${activeFilePath.split('/').pop()}` : 'No file context'}
          </span>
          <button type="button" className="chat-panel__send" onClick={handleSend}
            disabled={!input.trim() || !selectedAgentId || isStreaming}>➤</button>
        </div>
      </div>
    </div>
  );
}
