import { describe, expect, it } from 'bun:test';
import { GitRemoteTools } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-remote.config';

describe('GitRemoteTools', () => {
  it('has remote tools', () => {
    expect(GitRemoteTools.git_push).toBeDefined();
    expect(GitRemoteTools.git_pull).toBeDefined();
    expect(GitRemoteTools.git_fetch).toBeDefined();
    expect(GitRemoteTools.git_remote_list).toBeDefined();
    expect(GitRemoteTools.git_clone).toBeDefined();
  });
});
