import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { useChatShellState } from '@/client/lilka/features/chat/hooks/useChatShellState';

export interface SendableRecording {
  id: string;
  name: string;
  filePath: string;
  fileSize: number;
  durationMs: number;
}

function extensionFromPath(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx + 1).toLowerCase() : 'webm';
}

/**
 * Seeds the chat's "new conversation" draft with the recording attached, then
 * routes to the chat so the user can pick an agent and send it.
 */
export function useSendRecordingToChat() {
  const navigate = useNavigate();
  const { setDraft, getDraft, handleStartDraft } = useChatShellState();

  return useCallback(
    (recording: SendableRecording) => {
      const attachment: ChatComposerAttachment = {
        id: `attachment:${encodeURIComponent(recording.filePath)}`,
        name: `${recording.name}.webm`,
        extension: extensionFromPath(recording.filePath),
        size: recording.fileSize,
        path: recording.filePath,
        mimeType: 'video/webm',
      };

      const current = getDraft('new');
      const alreadyAttached = current.attachments.some((item) => item.path === attachment.path);
      const text = current.text || 'Segue a gravação de tela para análise.';
      setDraft('new', text, alreadyAttached ? current.attachments : [...current.attachments, attachment]);

      handleStartDraft();
      navigate('/chat');
    },
    [navigate, setDraft, getDraft, handleStartDraft],
  );
}
