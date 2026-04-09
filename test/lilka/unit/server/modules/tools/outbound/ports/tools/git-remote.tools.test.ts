import { describe, expect, it } from 'bun:test';
import { GitRemoteTools } from '@/server/modules/lilka/tools/outbound/seed/tools/git-tools/git-remote.tools';

describe('GitRemoteTools', () => {
  it('has remote tools', () => {
    expect(GitRemoteTools.git_push).toBeDefined();
    expect(GitRemoteTools.git_pull).toBeDefined();
    expect(GitRemoteTools.git_fetch).toBeDefined();
    expect(GitRemoteTools.git_remote_list).toBeDefined();
    expect(GitRemoteTools.git_clone).toBeDefined();
  });
});
