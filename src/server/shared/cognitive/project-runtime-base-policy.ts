import { type CognitivePolicy, CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

/** Empty project-owned policy before runtime behavior overlays (v0: no agent legacy composition). */
export function createProjectRuntimeBasePolicy(): CognitivePolicy {
  return CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: {},
    deniedEngines: [],
    toolFilter: { denied: [], allowed: [] },
    memory: {
      retrieval: false,
      scopes: [],
      writeMode: 'disabled',
      maxResults: 0,
      selectionFallback: 'error',
    },
    knowledge: { retrieval: false, selectionFallback: 'error' },
    children: { namedPolicy: 'own', dynamicPolicy: 'inherit_snapshot' },
  });
}
