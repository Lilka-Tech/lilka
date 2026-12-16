import type { CustomModelStepCandidate } from './custom-model-options';

export type RouterEntry = { type: 'model'; id: string; credentialId?: string };
export type RouterConfig = {
  version: 1;
  candidates: RouterEntry[];
  decisionModel: RouterEntry;
  synthesisModel?: RouterEntry;
  mode: 'select' | 'synthesize' | 'auto';
  timeoutMs: number;
  decisionTimeoutMs: number;
  maxOutputTokens: number;
  criteria: string;
};
export function isRouterModelEligible(model: CustomModelStepCandidate, role: 'candidate' | 'decision' | 'synthesis'): boolean {
  const kind = model.interactionKind ?? 'generative';
  return (
    !model.executionSequence?.length &&
    !model.routerConfig &&
    model.provider?.name !== 'custom-models' &&
    model.provider?.name !== 'lilka-free' &&
    model.provider?.name !== 'github-copilot-account' &&
    kind !== 'embedding' &&
    kind !== 'transcription' &&
    (role === 'decision' || kind !== 'choice')
  );
}
export function createRouterConfig(): RouterConfig {
  return {
    version: 1,
    candidates: [
      { type: 'model', id: '' },
      { type: 'model', id: '' },
    ],
    decisionModel: { type: 'model', id: '' },
    mode: 'select',
    timeoutMs: 30000,
    decisionTimeoutMs: 15000,
    maxOutputTokens: 2048,
    criteria: 'Priorize correção, aderência ao pedido, clareza e completude.',
  };
}
