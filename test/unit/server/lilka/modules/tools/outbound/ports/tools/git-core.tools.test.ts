import { describe, expect, it } from 'bun:test';
import { GitCoreTools } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-core.config';

describe('GitCoreTools', () => {
  it('has core git tools', () => {
    expect(GitCoreTools.git_status).toBeDefined();
    expect(GitCoreTools.git_add).toBeDefined();
    expect(GitCoreTools.git_commit).toBeDefined();
    expect(GitCoreTools.git_log).toBeDefined();
    expect(GitCoreTools.git_diff).toBeDefined();
    expect(GitCoreTools.git_reset).toBeDefined();
    expect(GitCoreTools.git_reset_hard).toBeDefined();
  });
});
