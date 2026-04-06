/**
 * Shared interface for LLM generation parameters.
 * Used by AgentEntity (per-agent overrides) and UserSettingsEntity (defaults with 'default' prefix).
 *
 * We use an interface (not TypeORM embedded entity) to keep backward-compatible
 * column names without prefix renaming.
 */
export interface GenerationConfigFields {
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}
