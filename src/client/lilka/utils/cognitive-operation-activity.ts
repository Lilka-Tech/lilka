import { type CognitiveOperationPayload, CognitiveOperationPayloadSchema } from '@/server/shared/types/cognitive-operation-event';

export type CognitiveOperationActivity = {
  id: string;
  kind: 'cognitive-operation';
  status: 'done' | 'error';
  payload: CognitiveOperationPayload;
};

/** The same allowlisted activity shape is used for live stream and persisted message hydration. */
export function parseCognitiveOperationActivity(raw: unknown): CognitiveOperationActivity | null {
  if (!raw || typeof raw !== 'object' || !('type' in raw) || raw.type !== 'cognitive-operation') return null;
  if (!('eventId' in raw) || typeof raw.eventId !== 'string' || !raw.eventId || raw.eventId.length > 256 || !('payload' in raw)) return null;
  const parsed = CognitiveOperationPayloadSchema.safeParse(raw.payload);
  if (!parsed.success) return null;
  return { id: raw.eventId, kind: 'cognitive-operation', status: parsed.data.outcome === 'rejected' ? 'error' : 'done', payload: parsed.data };
}
