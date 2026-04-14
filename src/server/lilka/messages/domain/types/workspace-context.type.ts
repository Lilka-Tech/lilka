/**
 * Minimal structural type describing workspace context data the
 * domain layer needs. Inbound DTOs may extend or conform to this shape.
 */
export interface WorkspaceContext {
  currentPath?: string;
}
