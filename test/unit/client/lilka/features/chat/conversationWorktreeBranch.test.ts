import { describe, expect, it } from 'bun:test';
import { conversationWorktreeBranch } from '@/client/lilka/features/chat/components/ChatSidebar/ChatSidebar';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

function conversation(members: Array<{ branch: string; managed: boolean }>): ConversationListItemResponse {
  return {
    workspaceSelection: {
      version: 1,
      members: members.map((member) => ({
        repositoryPath: `/repo/${member.branch}`,
        repositoryRelativePath: member.branch,
        worktreePath: `/wt/${member.branch}`,
        branch: member.branch,
        detached: false,
        managed: member.managed,
      })),
    },
  } as unknown as ConversationListItemResponse;
}

describe('conversationWorktreeBranch', () => {
  it('returns null when there is no managed member', () => {
    expect(conversationWorktreeBranch(conversation([{ branch: 'main', managed: false }]))).toBeNull();
    expect(conversationWorktreeBranch({} as ConversationListItemResponse)).toBeNull();
  });

  it('returns the single managed branch', () => {
    expect(conversationWorktreeBranch(conversation([{ branch: 'minha-feature', managed: true }]))).toBe('minha-feature');
  });

  it('joins distinct managed branches across repositories (multi-repo)', () => {
    const result = conversationWorktreeBranch(
      conversation([
        { branch: 'feat-api', managed: true },
        { branch: 'feat-web', managed: true },
        { branch: 'main', managed: false },
      ]),
    );
    expect(result).toBe('feat-api, feat-web');
  });

  it('deduplicates identical branch names', () => {
    expect(
      conversationWorktreeBranch(
        conversation([
          { branch: 'shared', managed: true },
          { branch: 'shared', managed: true },
        ]),
      ),
    ).toBe('shared');
  });
});
