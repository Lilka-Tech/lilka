export const JEV_DECISION_MODEL_ALIAS = '@jev';

export function resolveDecisionModelIdAlias(raw: string | undefined, jevModelId: string | null | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed === JEV_DECISION_MODEL_ALIAS) return jevModelId?.trim() || undefined;
  return trimmed;
}

export function resolvePromptDecisionModelAliases(prompts: Record<string, string>, jevModelId: string | null | undefined): Record<string, string> {
  const decisionModelId = resolveDecisionModelIdAlias(prompts.decisionModelId, jevModelId);
  if (!decisionModelId || decisionModelId === prompts.decisionModelId) return prompts;
  return { ...prompts, decisionModelId };
}
