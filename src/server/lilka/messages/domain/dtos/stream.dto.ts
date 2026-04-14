import { z } from 'zod';
import type { StreamInput as DomainStreamInput } from '../../domain/types/stream-input.type';
import type { WorkspaceContext as DomainWorkspaceContext } from '../../domain/types/workspace-context.type';

const WorkspaceContextSchema = z.object({
  currentPath: z.string().optional(),
});

export const SubscriptionStreamInput = z.object({
  taskId: z.uuid(),
  userPrompt: z.string().min(1, 'User prompt must not be empty'),
  agentId: z.uuid(),
  context: WorkspaceContextSchema.optional(),
});

export type StreamInput = z.infer<typeof SubscriptionStreamInput> & DomainStreamInput;

// Structural conformance check: the inferred schema type must satisfy the
// domain WorkspaceContext shape (DIP: inbound conforms to domain contract).
type _AssertWorkspaceContextCompat =
  z.infer<typeof WorkspaceContextSchema> extends DomainWorkspaceContext ? true : never;
const _workspaceContextCompat: _AssertWorkspaceContextCompat = true;
void _workspaceContextCompat;

export type WorkspaceContext = DomainWorkspaceContext;
