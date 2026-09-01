export const CONTEXT_COMPACTION_RATIO = 0.7;

export function resolveEffectiveContextWindow(declaredWindow?: number | null, userCap?: number | null): number | null {
  const declared = declaredWindow && declaredWindow > 0 ? declaredWindow : null;
  const cap = userCap && userCap > 0 ? userCap : null;
  if (declared && cap) return Math.min(declared, cap);
  return declared ?? cap;
}

export function contextCompactionThreshold(contextWindow?: number | null): number | null {
  return contextWindow && contextWindow > 0 ? Math.floor(contextWindow * CONTEXT_COMPACTION_RATIO) : null;
}
