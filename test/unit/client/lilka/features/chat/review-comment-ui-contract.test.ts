import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('review comment UI contract', () => {
  it('keeps feedback in the main composer instead of a sidebar action or dialog', () => {
    const chatPage = read('src/client/lilka/features/chat/ChatPage.tsx');
    const changesPanel = read('src/client/lilka/features/chat/components/ChangesPanel/ChangesPanel.tsx');
    const harnessAgents = read('src/client/lilka/features/projects/harness/sections/HarnessAgentsContent.tsx');

    expect(chatPage).toContain("kind: 'review-comment'");
    expect(chatPage).toContain('onAttachmentOpen');
    expect(chatPage).not.toContain('<IntegrationStrip');
    expect(chatPage).not.toContain('Integrar agora');
    expect(chatPage).not.toContain('Adiar');
    expect(harnessAgents).toContain('O trabalho é integrado automaticamente após o período de inatividade.');
    expect(chatPage).toContain('setWorkspacePendingFeedback');
    expect(chatPage).not.toContain('conversation.baselineSha ?? conversation.id');
    expect(chatPage).not.toContain('conversation.baselineSha ?? conversation.updatedAt');
    expect(chatPage).not.toContain('FeedbackDialog');
    expect(changesPanel).not.toContain('Enviar feedback');
    expect(changesPanel).not.toContain('onSubmitFeedback');
  });

  it('does not expose task-level worktree choices', () => {
    const form = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');

    expect(form).not.toContain('Executar em worktree isolada');
    expect(form).not.toContain('worktreeCompletionAction');
    expect(form).not.toContain('useWorktree,');
  });
});
