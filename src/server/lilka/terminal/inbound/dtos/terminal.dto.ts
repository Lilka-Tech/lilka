import { z } from 'zod';
import { WorkspaceSelectionSchema } from '@/server/lilka/projects/worktrees/inbound/dtos/worktree.dto';
import { DEFAULT_TERMINAL_SESSION_POLICY } from '../../domain/policies/terminal-session.policy';

export const CreateTerminalInput = z.object({
  cols: z.number().int().min(1).default(80),
  rows: z.number().int().min(1).default(24),
  projectId: z.string().uuid(),
  /** Optional checkout hint from the UI; composite projects open at the configured project folder. */
  worktreePath: z.string().min(1).optional(),
  repositoryPath: z.string().min(1).optional(),
  selection: WorkspaceSelectionSchema.optional(),
});

export const TerminalWriteInput = z.object({
  sessionId: z.uuid(),
  data: z.string().refine((data) => Buffer.byteLength(data, 'utf8') <= DEFAULT_TERMINAL_SESSION_POLICY.maxInputBytes, {
    message: `Terminal input exceeds maximum ${DEFAULT_TERMINAL_SESSION_POLICY.maxInputBytes} bytes`,
  }),
});

export const TerminalResizeInput = z.object({
  sessionId: z.uuid(),
  cols: z.number().int().min(1),
  rows: z.number().int().min(1),
});

export const TerminalDestroyInput = z.object({ sessionId: z.uuid() });
export const TerminalSubscribeInput = z.object({ sessionId: z.uuid() });
export const TerminalSessionProcessesInput = z.object({ sessionId: z.uuid() });
export const TerminalStopProcessInput = z.object({ sessionId: z.uuid(), pid: z.number().int().positive() });

export const TerminalProcessResponseSchema = z.object({
  pid: z.number(),
  ppid: z.number(),
  command: z.string(),
  args: z.string(),
  state: z.string(),
  depth: z.number(),
});

export const TerminalSessionProcessesResponseSchema = TerminalProcessResponseSchema.array();

export const TerminalSessionResponseSchema = z.object({
  id: z.uuid(),
  pid: z.number(),
  cols: z.number(),
  rows: z.number(),
  cwd: z.string(),
  createdAt: z.date(),
  projectId: z.string().nullable().optional(),
  scopeId: z.string().nullable().optional(),
  workspacePath: z.string().nullable().optional(),
  integrationStatus: z.enum(['active', 'integrated', 'conflicted', 'failed']).optional(),
});

export const TerminalSessionListResponseSchema = TerminalSessionResponseSchema.array();
export const TerminalDataResponseSchema = z.object({
  sessionId: z.string(),
  data: z.string(),
});
export const TerminalSuccessResponseSchema = z.object({ success: z.boolean() });

export type CreateTerminalInput = z.infer<typeof CreateTerminalInput>;
export type TerminalWriteInput = z.infer<typeof TerminalWriteInput>;
export type TerminalResizeInput = z.infer<typeof TerminalResizeInput>;
export type TerminalDestroyInput = z.infer<typeof TerminalDestroyInput>;
export type TerminalSubscribeInput = z.infer<typeof TerminalSubscribeInput>;
export type TerminalSessionProcessesInput = z.infer<typeof TerminalSessionProcessesInput>;
export type TerminalStopProcessInput = z.infer<typeof TerminalStopProcessInput>;
export type TerminalProcessResponse = z.infer<typeof TerminalProcessResponseSchema>;
