import { describe, expect, it } from 'bun:test';
import { GitTagTools } from '@/server/modules/lilka/tools/outbound/seed/tools/git-tools/git-tag.tools';

describe('GitTagTools', () => {
  it('has tag tools', () => {
    expect(GitTagTools.git_tag_list).toBeDefined();
    expect(GitTagTools.git_tag_create).toBeDefined();
    expect(GitTagTools.git_tag_delete).toBeDefined();
  });
});
