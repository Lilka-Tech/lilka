import { Input, Mutation, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { RemotePlatformSessionService } from '../../domain/services/remote-platform-session.service';

const InputSchema = z
  .object({
    accessToken: z.string().min(1).nullable(),
    tenantId: z.string().min(1).nullable(),
    clientRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();
@Router()
export class RemoteSessionRouter {
  constructor(private readonly sessions: RemotePlatformSessionService) {}
  @Mutation({ input: InputSchema, output: z.object({ ready: z.boolean() }) })
  syncSession(@Input() input: z.infer<typeof InputSchema>) {
    return this.sessions.syncSession(input);
  }
}
