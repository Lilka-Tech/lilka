type DirtyListener = () => void;

class ProjectSyncDirtyTracker {
  private dirtyProjectIds = new Set<string>();
  private listeners = new Set<DirtyListener>();

  markDirty(projectId: string): void {
    if (!projectId) return;
    const changed = !this.dirtyProjectIds.has(projectId);
    this.dirtyProjectIds.add(projectId);
    if (changed) this.notify();
  }

  clearDirty(projectId: string): void {
    if (this.dirtyProjectIds.delete(projectId)) {
      this.notify();
    }
  }

  isDirty(projectId: string): boolean {
    return this.dirtyProjectIds.has(projectId);
  }

  getDirtyProjectIds(): string[] {
    return [...this.dirtyProjectIds];
  }

  subscribe(listener: DirtyListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const projectSyncDirtyTracker = new ProjectSyncDirtyTracker();
