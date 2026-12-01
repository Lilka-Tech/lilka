import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('project background query contract', () => {
  it('does not build a portable snapshot to render Harness overview metrics', () => {
    const overview = read('src/client/lilka/features/projects/harness/sections/HarnessOverviewContent.tsx');

    expect(overview).not.toContain('buildProjectSnapshot.useQuery');
    expect(overview).toContain('taskRouter.queryTasks.useQuery');
  });

  it('polls conversation runs only while an execution is active', () => {
    const activity = read('src/client/lilka/features/conversation-debugger/ConversationActivity.tsx');
    const debuggerSource = read('src/client/lilka/features/conversation-debugger/ConversationDebugger.tsx');

    expect(activity).toContain("run.status === 'running'");
    expect(activity).not.toContain('{ refetchInterval: 5_000 }');
    expect(debuggerSource).toContain("run.status === 'running'");
    expect(debuggerSource).not.toContain('refetchInterval: follow && documentVisible ?');
  });

  it('does not poll all project conversations for memory automation status', () => {
    const automation = read('src/client/lilka/features/memories/components/MemoryScopePanel.tsx');

    expect(automation).not.toContain('refetchInterval: 5_000');
  });

  it('drives workspace changes from the filesystem watcher instead of polling', () => {
    const view = read('src/client/lilka/features/projects/views/WorkspaceChangesView.tsx');

    expect(view).not.toContain('refetchInterval: 15_000');
    expect(view).not.toContain('refetchInterval: 10_000');
    expect(view).toContain('filesystemWatcherRouter.subscribeFolderChanges.useSubscription');
    expect(view).toContain('worktreeRouter.listProjectWorktrees.invalidate');
    expect(view).toContain('worktreeRouter.queryWorkspaceChanges.invalidate');
  });

  it('drives the MCP catalog from a live subscription instead of polling', () => {
    const layout = read('src/client/lilka/features/console/views/McpView/McpLayout.tsx');

    expect(layout).not.toContain('refetchInterval: 5000');
    expect(layout).toContain('mcpRouter.subscribeMcpCatalog.useSubscription');
    expect(layout).toContain('mcpRouter.queryMcpCatalog.setData');
  });
});
