export const FALLBACK_CONTINUATION_PROMPT = `Provider continuation handoff
The previous provider failed before completing this turn. Continue from the partial work below.
Do not repeat tools that already completed successfully; use the recorded results instead.
Complete the user's request from where the previous provider stopped.`;
