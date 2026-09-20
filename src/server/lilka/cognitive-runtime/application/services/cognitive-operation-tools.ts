import { generateText, type ToolSet, tool } from 'ai';
import { z } from 'zod';
import type { CognitivePolicy } from '../../domain/types/cognitive-policy.types';
import type { CognitiveModelRouterService } from './cognitive-model-router.service';

const descriptions = {
  reasoning: 'Ask the configured reasoning engine to analyze a bounded problem. Supply the relevant facts and a concrete question. It cannot execute tools.',
  generation: 'Ask the configured generation engine to produce text or structured content from the facts you supply. It cannot execute tools.',
  coding: 'Ask the configured coding engine to produce or review code from the requirements and source you supply. It cannot edit files or execute tools.',
} as const;

/** Explicit role calls, with bounded per-call context; the controlling loop remains the executor. */
export function cognitiveOperationTools(
  policy: CognitivePolicy,
  router: CognitiveModelRouterService,
  context: { traceId?: string; modelCallId?: string },
): ToolSet {
  const tools: ToolSet = {};
  for (const operation of ['reasoning', 'generation', 'coding'] as const) {
    if (!policy.routes[operation]?.engines.length) continue;
    tools[`cognitive_${operation}`] = tool({
      description: descriptions[operation],
      inputSchema: z.object({ instruction: z.string().min(1).max(64_000) }).strict(),
      execute: async ({ instruction }, options) => {
        const result = await generateText({
          model: router.createModel(policy, operation, context),
          prompt: instruction,
          system: descriptions[operation],
          abortSignal: options.abortSignal,
          maxRetries: 0,
        });
        return result.text;
      },
    });
  }
  return tools;
}
