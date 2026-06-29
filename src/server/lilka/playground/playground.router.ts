import { Injectable } from '@nestjs/common';
import { Input, Mutation, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { PlaygroundService } from './playground.service';

const executeInputSchema = z.object({
  modelIds: z.array(z.string()),
  prompt: z.string(),
  systemPrompt: z.string().optional(),
  temperature: z.number().optional().default(0.7),
  maxTokens: z.number().optional().default(1000),
});

@Injectable()
@Router()
export class PlaygroundRouter {
  constructor(private readonly playgroundService: PlaygroundService) {}

  @Mutation({ input: executeInputSchema })
  async execute(@Input() input: z.infer<typeof executeInputSchema>) {
    return this.playgroundService.execute(input);
  }
}
