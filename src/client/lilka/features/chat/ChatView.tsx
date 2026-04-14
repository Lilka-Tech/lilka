import { AgentHistorySidebar } from '../cowork/components/organisms/ChatThread/AgentHistorySidebar';
import './ChatView.css';

export default function ChatView() {
  return (
    <div className="chat-view">
      <div className="chat-view__container">
        <div className="chat-view__panel">
          <AgentHistorySidebar />
        </div>
      </div>
    </div>
  );
}
