import { modelHasCapability } from '@/shared/models/model-capabilities';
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
  const canGenerateText = modelHasCapability(model, 'text_generation');
  const canDecide = modelHasCapability(model, 'decisions');
  return (
    !model.executionSequence?.length &&
    !model.routerConfig &&
    model.provider?.name !== 'custom-models' &&
    model.provider?.name !== 'lilka-free' &&
    model.provider?.name !== 'github-copilot-account' &&
    (role === 'decision' ? canGenerateText || canDecide : canGenerateText)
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
