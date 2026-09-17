import { z } from 'zod';

export const GuideKindSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100);
export const GuideSourceTypeSchema = z.enum(['workspace-file', 'managed']);
export const GuideLoadingSchema = z.enum(['always', 'on-match', 'on-demand']);
export const GuideAudienceSchema = z.enum(['all-project-agents', 'selected-agents']);

export type GuideKind = z.infer<typeof GuideKindSchema>;
export type GuideSourceType = z.infer<typeof GuideSourceTypeSchema>;
export type GuideLoading = z.infer<typeof GuideLoadingSchema>;
export type GuideAudience = z.infer<typeof GuideAudienceSchema>;

export const GuideMatchersSchema = z
  .object({
    intents: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
    paths: z.array(z.string().trim().min(1).max(500)).max(100).default([]),
    tools: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  })
  .default({ intents: [], paths: [], tools: [] });

export type GuideMatchers = z.infer<typeof GuideMatchersSchema>;

export type ResolvedGuide = {
  id: string;
  name: string;
  description: string;
  kind: GuideKind;
  loading: GuideLoading;
  content: string;
  sourceType: GuideSourceType;
  sourcePath: string | null;
  hash: string;
  version: number;
  required: boolean;
  reasons: string[];
};

export type ResolvedGuideContext = {
  injected: ResolvedGuide[];
  discoverable: Array<Omit<ResolvedGuide, 'content'>>;
  failures: Array<{ guideId: string; name: string; error: string; required: boolean }>;
};
