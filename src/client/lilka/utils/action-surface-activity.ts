import { type ActionSurfaceTraceEvent, ActionSurfaceTraceEventSchema } from '@/server/shared/types/action-surface';

export type ActionSurfaceActivity = {
  id: string;
  kind: 'action-surface';
  status: 'done';
  payload: ActionSurfaceTraceEvent;
};
export function parseActionSurfaceActivity(raw: unknown): ActionSurfaceActivity | null {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('type' in raw) ||
    raw.type !== 'action-surface' ||
    !('eventId' in raw) ||
    typeof raw.eventId !== 'string' ||
    !raw.eventId ||
    raw.eventId.length > 256 ||
    !('payload' in raw)
  )
    return null;
  const parsed = ActionSurfaceTraceEventSchema.safeParse(raw.payload);
  return parsed.success
    ? {
        id: raw.eventId,
        kind: 'action-surface',
        status: 'done',
        payload: parsed.data,
      }
    : null;
}
