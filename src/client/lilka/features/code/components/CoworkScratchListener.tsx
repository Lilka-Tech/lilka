import { useEffect } from 'react';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { consumePendingCoworkScratch } from '@/client/lilka/features/code/utils/coworkScratchBridge';
import { OPEN_COWORK_SCRATCH_EVENT, type OpenCoworkScratchDetail } from '@/client/lilka/lib/events';

export function CoworkScratchListener({ projectId }: { projectId?: string }) {
  const { openScratchDocument } = useEditor();

  useEffect(() => {
    if (!projectId) return;

    const open = (detail: OpenCoworkScratchDetail) => {
      if (detail.projectId !== projectId) return;
      openScratchDocument(detail.title, detail.content, detail.language ?? 'plaintext');
    };

    const pending = consumePendingCoworkScratch(projectId);
    if (pending) open(pending);

    const handler = (event: Event) => {
      const detail = (event as CustomEvent<OpenCoworkScratchDetail>).detail;
      if (detail) open(detail);
    };

    window.addEventListener(OPEN_COWORK_SCRATCH_EVENT, handler);
    return () => window.removeEventListener(OPEN_COWORK_SCRATCH_EVENT, handler);
  }, [openScratchDocument, projectId]);

  return null;
}
