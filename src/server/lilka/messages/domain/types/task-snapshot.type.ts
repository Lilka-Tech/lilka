/**
 * Local read-only projection of a Task used by the messages module.
 * Messages only needs the id (existence check) and the optional commandId
 * (to resolve an input template in GenerateStreamUseCase).
 */
export interface TaskSnapshot {
  id: string;
  commandId?: string | null;
}
