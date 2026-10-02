/**
 * The Jev family are System 1 decision models: they never write free text, they only
 * answer typed decision questions (Choice / Bool / Score). Any model whose name or id
 * contains "jev" — including a Jev imported through the OpenRouter catalog — must be
 * classified as `interactionKind: 'choice'` so the runtime drives it as a decision model
 * instead of a generative one. This keeps a single source of truth for that rule.
 */

/** Decision output modalities a Jev-family model exposes (Choice, Bool, Score). */
export const JEV_OUTPUT_MODALITIES = ['decision:choice', 'decision:noul', 'decision:score'] as const;

/** True when any of the provided identifiers marks this as a Jev-family model. */
export function isJevFamily(...identifiers: Array<string | null | undefined>): boolean {
  return identifiers.some((identifier) => typeof identifier === 'string' && identifier.toLowerCase().includes('jev'));
}
