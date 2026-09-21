import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { LayaRuntimeService } from '../../application/services/laya-runtime.service';

export const RuntimeStatusSchema = z.object({
  state: z.enum(['healthy', 'unhealthy', 'stopped']),
  ownership: z.enum(['lilka', 'external', 'stopped']),
  endpoint: z.string(),
  checkpointPath: z.string(),
  checkpoint: z.string().optional(),
  pid: z.number().optional(),
  error: z.string().optional(),
  canStart: z.boolean(),
  canStop: z.boolean(),
});

export const CandidateSchema = z.object({ id: z.string().trim().min(1).max(100), description: z.string().trim().min(1).max(500) });
export const DecisionInputSchema = z
  .object({
    state: z.string().trim().min(1).max(20_000),
    questionId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_.:-]+$/)
      .max(100),
    instructions: z.string().trim().min(1).max(1_000),
    candidates: z.array(CandidateSchema).min(2).max(20),
  })
  .superRefine((value, context) => {
    const ids = new Set<string>();
    value.candidates.forEach((candidate, index) => {
      if (ids.has(candidate.id)) context.addIssue({ code: 'custom', path: ['candidates', index, 'id'], message: 'Candidate IDs must be unique.' });
      ids.add(candidate.id);
    });
  });

@Router({ alias: 'layaRuntimeRouter' })
export class LayaRuntimeRouter {
  constructor(private readonly runtime: LayaRuntimeService) {}

  @Query({ output: RuntimeStatusSchema })
  status() {
    return this.runtime.status();
  }

  @Mutation({ output: RuntimeStatusSchema })
  start() {
    return this.call(() => this.runtime.start());
  }

  @Mutation({ output: RuntimeStatusSchema })
  stop() {
    return this.call(() => this.runtime.stop());
  }

  @Mutation({ input: DecisionInputSchema, output: z.unknown() })
  decide(@Input() input: z.infer<typeof DecisionInputSchema>) {
    return this.call(() => this.runtime.decide(input));
  }

  private async call<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: error instanceof Error ? error.message : String(error), cause: error });
    }
  }
}
