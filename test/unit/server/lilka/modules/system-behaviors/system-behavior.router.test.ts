import { expect, test } from 'bun:test';
import { ConflictException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { SystemBehaviorRouter } from '@/server/lilka/system-behaviors/inbound/routers/system-behavior.router';

test('revision conflicts preserve machine-readable CONFLICT at the RPC boundary', async () => {
  const conflict = async () => {
    throw new ConflictException('BEHAVIOR_PROMPT_REVISION_CONFLICT');
  };
  const router = new SystemBehaviorRouter({ update: conflict, restore: conflict } as never, {} as never);
  for (const result of [
    () => router.updateSystemBehavior({ behaviorKey: 'context-compression' }),
    () => router.restoreSystemBehavior({ behaviorKey: 'context-compression', projectId: 'project' }),
  ]) {
    try {
      await result();
      throw new Error('expected conflict');
    } catch (error) {
      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).code).toBe('CONFLICT');
      expect((error as Error).message).toBe('BEHAVIOR_PROMPT_REVISION_CONFLICT');
    }
  }
});
