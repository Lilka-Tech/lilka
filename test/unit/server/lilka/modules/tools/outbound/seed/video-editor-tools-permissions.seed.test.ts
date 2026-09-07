import { describe, expect, it, mock } from 'bun:test';
import { VideoEditorToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/video-editor-tools-permissions.seed';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('VideoEditorToolsPermissionsSeed', () => {
  it('grants video, ai, filesystem, and system tools to the Video Editor agent', async () => {
    const giveToolCallPermissionUseCase = {
      execute: mock(async () => undefined),
    };
    const toolCallPermissionRepo = {
      findOne: mock(async () => null),
    };
    const seed = new VideoEditorToolsPermissionsSeed(
      {
        execute: mock(async () => [
          { id: 'agent-video', name: 'Video Editor' },
          { id: 'agent-other', name: 'Other' },
        ]),
      } as never,
      toolCallPermissionRepo as never,
      giveToolCallPermissionUseCase as never,
      {
        execute: mock(async ({ name }: { name: string }) => [{ id: `tool-${name}` }]),
      } as never,
      {
        values: mock(() => [
          { name: 'probe_media', group: 'video' },
          { name: 'transcribe_video', group: 'ai' },
          { name: 'file_write', group: 'filesystem' },
          { name: 'run_shell', group: 'system' },
          { name: 'git_status', group: 'git' },
          { name: 'progressive_tool_instructions', group: 'ai', dbSource: 'instruction' },
          { name: 'execute_tool', group: 'ai' },
        ]),
      } as never,
    );

    await seed.seedPermissions();

    expect(giveToolCallPermissionUseCase.execute).toHaveBeenCalledTimes(4);
    expect(giveToolCallPermissionUseCase.execute).toHaveBeenCalledWith({
      agentId: 'agent-video',
      kind: ToolCallPermissionKind.TOOL,
      toolId: 'tool-probe_media',
    });
  });
});
