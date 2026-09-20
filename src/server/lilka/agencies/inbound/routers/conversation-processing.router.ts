import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ConversationProcessingRunSchema } from '@/server/shared/types/conversation-processing';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { ConversationProcessingService } from '../../application/services/conversation-processing.service';
import { ConversationProcessingSeedService } from '../../outbound/seed/conversation-processing.seed';
import { AgencyResponseSchema } from '../dtos/agency.dto';

const AgencyInput = z.object({ agencyId: UuidSchema });
const RunInput = AgencyInput.extend({ conversationId: UuidSchema });
const SeedInput = z.object({ projectId: UuidSchema });
@Router()
export class ConversationProcessingRouter {
  constructor(
    private readonly processing: ConversationProcessingService,
    private readonly seed: ConversationProcessingSeedService,
  ) {}
  @Mutation({ input: SeedInput, output: z.object({ agency: AgencyResponseSchema, missingConfiguration: z.array(z.string()), seedVersion: z.literal(1) }) })
  installSeed(@Input() input: z.infer<typeof SeedInput>) {
    return this.seed.install(input.projectId);
  }
  @Mutation({ input: RunInput, output: ConversationProcessingRunSchema })
  run(@Input() input: z.infer<typeof RunInput>) {
    return this.processing.run(input);
  }
  @Query({ input: AgencyInput, output: z.array(ConversationProcessingRunSchema) })
  runs(@Input() input: z.infer<typeof AgencyInput>) {
    return this.processing.runs(input.agencyId);
  }
}
