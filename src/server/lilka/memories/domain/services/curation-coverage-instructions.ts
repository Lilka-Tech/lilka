import type { HistorySourceReference } from '../history.types';

/** Select capture guidance from server-owned source kinds, never evidence text. */
export function curationCoverageInstructions(sources: readonly Pick<HistorySourceReference, 'kind'>[]): string {
  const common = 'Do not infer inactivity or absence of a decision from missing or truncated content; qualify conclusions affected by actual coverage gaps.';
  const structured =
    'Conversations, executions and Chronicles are structured sources, not screen captures. Do not invent accessibility or screenshot availability flags for them, or describe them as incomplete screen capture. Their absent capture flags are not evidence of a capture failure or proof of completeness.';
  if (!sources.some((source) => source.kind === 'computer-history')) return `${structured} ${common}`;
  return `For computer-history sources only: accessibilityAvailable=false means no accessibility text was captured; accessibilityTextLimitReached=true means the text budget was reached and content may be omitted. Missing coverage flags on legacy computer-history evidence do not prove completeness. ${structured} ${common}`;
}
