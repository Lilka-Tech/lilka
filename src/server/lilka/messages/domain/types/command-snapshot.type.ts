/**
 * Local read-only projection of a Command used by the messages module.
 * Only the id and input-template string are consumed in
 * GenerateStreamUseCase.applyCommandTemplate.
 */
export interface CommandSnapshot {
  id: string;
  inputTemplate?: string | null;
}
