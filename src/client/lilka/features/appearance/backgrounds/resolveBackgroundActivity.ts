import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import { inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import type { AppearanceBackgroundActivity } from '@/server/shared/schemas/appearance-schemas';

/** Resolves the visible reaction from the latest ordered protocol activity. */
export function resolveBackgroundActivity(streaming: ConversationStreamingState): AppearanceBackgroundActivity {
  if (streaming.acpUserPrompt?.status === 'pending') return 'awaiting-user';

  const activeTool = streaming.toolCalls.findLast((toolCall) => toolCall.out === undefined);
  if (activeTool) return 'tool-running';

  const latestPart = streaming.parts.at(-1);
  if (latestPart?.type === 'activity' && latestPart.activity.kind === 'context-compaction') {
    if (latestPart.activity.status === 'running') return 'compacting';
    if (latestPart.activity.status === 'error') return 'compaction-error';
  }

  if (latestPart?.type === 'tool-call') {
    const status = inferToolOutputStatus(latestPart.toolCall.out);
    if (status === 'error' || status === 'denied') return 'tool-error';
  }

  if (latestPart?.type === 'reasoning' && latestPart.isActive !== false) return 'thinking';
  if (latestPart?.type === 'text' || streaming.text) return 'responding';
  return 'pending';
}
