import { describe, expect, it } from 'bun:test';
import { GitTagTools } from '@/server/modules/lilka/tools/outbound/ports/tools/git-tag.tools';

describe('GitTagTools', () => {
  it('has tag tools', () => {
    expect(GitTagTools.git_tag_list).toBeDefined();
    expect(GitTagTools.git_tag_create).toBeDefined();
    expect(GitTagTools.git_tag_delete).toBeDefined();
  });
});
