import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { type ChatComposerAttachment, isReviewCommentAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { useChatShellState } from '@/client/lilka/features/chat/hooks/useChatShellState';
import { getRecordingFramesUrl } from '../recordingUrls';

export interface SendableRecording {
  id: string;
  name: string;
  filePath: string;
  fileSize: number;
  durationMs: number;
  projectId: string;
  filename: string;
}

type ExtractedRecordingFrame = {
  path: string;
  name: string;
  mimeType: string;
  size: number;
};

type ExtractedRecordingAudio = {
  path: string;
  name: string;
  mimeType: string;
  size: number;
  transcript: string | null;
  transcriptStatus: 'completed' | 'no-openai-provider' | 'failed';
  transcriptError?: string;
};

type RecordingContextPayload = {
  frames?: ExtractedRecordingFrame[];
  audio?: ExtractedRecordingAudio | null;
};

function extensionFromPath(path: string, fallback = 'jpg'): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx + 1).toLowerCase() : fallback;
}

async function extractRecordingContext(recording: SendableRecording): Promise<RecordingContextPayload> {
  const response = await fetch(getRecordingFramesUrl(recording.projectId, recording.filename), { method: 'POST' });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Falha ao extrair contexto da gravação (${response.status})`);
  }
  return (await response.json()) as RecordingContextPayload;
}

/**
 * Seeds the chat's "new conversation" draft with the recording attached, then
 * routes to the chat so the user can pick an agent and send it.
 */
export function useSendRecordingToChat() {
  const navigate = useNavigate();
  const { setDraft, getDraft, handleStartDraft } = useChatShellState();

  return useCallback(
    async (recording: SendableRecording) => {
      const context = await extractRecordingContext(recording);
      const frames = context.frames ?? [];
      const frameAttachments: ChatComposerAttachment[] = frames.map((frame, index) => ({
        id: `recording-frame:${recording.id}:${index}:${encodeURIComponent(frame.path)}`,
        name: frame.name,
        extension: extensionFromPath(frame.path),
        size: frame.size,
        path: frame.path,
        mimeType: frame.mimeType,
      }));
      const audioAttachment: ChatComposerAttachment | null = context.audio
        ? {
            id: `recording-audio:${recording.id}:${encodeURIComponent(context.audio.path)}`,
            name: context.audio.name,
            extension: extensionFromPath(context.audio.path, 'mp3'),
            size: context.audio.size,
            path: context.audio.path,
            mimeType: context.audio.mimeType,
          }
        : null;

      const current = getDraft('new');
      const existingPaths = new Set(
        current.attachments
          .filter((item) => !isReviewCommentAttachment(item))
          .map((item) => item.path)
          .filter(Boolean),
      );
      const extractedAttachments = audioAttachment ? [...frameAttachments, audioAttachment] : frameAttachments;
      const nextAttachments = [
        ...current.attachments,
        ...extractedAttachments.filter((item) => !isReviewCommentAttachment(item) && !existingPaths.has(item.path)),
      ];
      const transcriptLines =
        context.audio?.transcriptStatus === 'completed' && context.audio.transcript
          ? ['Transcrição do áudio:', context.audio.transcript]
          : context.audio
            ? [
                'Áudio extraído: audio.mp3',
                context.audio.transcriptStatus === 'no-openai-provider'
                  ? 'Transcrição automática indisponível: configure um provedor OpenAI para transcrever áudio.'
                  : `Transcrição automática falhou${context.audio.transcriptError ? `: ${context.audio.transcriptError}` : '.'}`,
              ]
            : ['Áudio: nenhum track de áudio foi encontrado nesta gravação.'];
      const text =
        current.text ||
        [
          'Analise esta gravação de tela a partir dos frames anexados.',
          `Gravação: ${recording.name}`,
          `Duração: ${Math.round(recording.durationMs / 1000)}s`,
          `Arquivo original: ${recording.filePath}`,
          '',
          ...transcriptLines,
        ].join('\n');
      setDraft('new', text, nextAttachments);

      handleStartDraft();
      navigate(`/projects/${recording.projectId}/chat`);
    },
    [navigate, setDraft, getDraft, handleStartDraft],
  );
}
