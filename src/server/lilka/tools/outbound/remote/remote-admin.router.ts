import { Input, Mutation, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { RemoteAdminRequestSchema } from './remote-administration.schema';
import { RemoteAdministrationService } from './remote-administration.service';
@Router()
export class RemoteAdminRouter {
  constructor(private readonly administration: RemoteAdministrationService) {}
  @Mutation({ input: RemoteAdminRequestSchema, output: z.unknown() })
  execute(@Input() request: z.infer<typeof RemoteAdminRequestSchema>) {
    return this.administration.execute(request.projectId, request.group, request.input);
  }
}
