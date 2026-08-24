import { OPEN_COWORK_SCRATCH_EVENT, type OpenCoworkScratchDetail } from '@/client/lilka/lib/events';

let pendingCoworkScratch: OpenCoworkScratchDetail | null = null;

export function setPendingCoworkScratch(detail: OpenCoworkScratchDetail): void {
  pendingCoworkScratch = detail;
}

export function consumePendingCoworkScratch(projectId: string): OpenCoworkScratchDetail | null {
  if (!pendingCoworkScratch || pendingCoworkScratch.projectId !== projectId) return null;
  const detail = pendingCoworkScratch;
  pendingCoworkScratch = null;
  return detail;
}

export function dispatchOpenCoworkScratch(detail: OpenCoworkScratchDetail): void {
  window.dispatchEvent(new CustomEvent(OPEN_COWORK_SCRATCH_EVENT, { detail }));
}
