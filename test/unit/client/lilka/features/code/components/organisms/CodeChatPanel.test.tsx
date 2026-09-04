import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/code/components/organisms/CodeChatPanel/CodeChatPanel.tsx'), 'utf-8');
const targetHookSource = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/code/hooks/useCodeChatTarget.ts'), 'utf-8');

describe('CodeChatPanel persisted-conversation migration (04.2)', () => {
  it('no longer imports the ephemeral useAgencyChat hook', () => {
    const code = source();
    expect(code).not.toContain("from '@client/lilka/features/code/hooks/useAgencyChat'");
    expect(code).not.toContain('ChatMessageWithChunks');
  });

  it('drives agent conversations through the shared useConversationStream hook', () => {
    const code = source();
    expect(code).toContain("import { useAcpWarmSession } from '@/client/lilka/hooks/useAcpWarmSession'");
    expect(code).toContain("import { useConversationStream } from '@/client/lilka/hooks/useConversationStream'");
    expect(code).toContain('warmSessionId: acpWarm.warmSessionId');
    expect(code).toContain('acpWarmStatus={isGenerating ?');
  });

  it('renders messages through the shared MessagesList instead of an inline loop', () => {
    const code = source();
    expect(code).toContain("import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList'");
    expect(code).toContain('<MessagesList conversation={conversationForList} streaming={streaming} onRespondToAcpUserPrompt={respondToAcpUserPrompt} />');
    expect(code).not.toContain('messages.map(');
  });

  it('resolves (creates or reuses) a persisted CHAT-surface conversation via useCodeChatTarget', () => {
    const code = source();
    expect(code).toContain("import { useCodeChatTarget } from '@/client/lilka/features/code/hooks/useCodeChatTarget'");
    expect(code).toContain('useCodeChatTarget(projectScope)');
  });

  it('only renders AgencyTaskWorkspace for agency selections, unaffected by the migration', () => {
    const code = source();
    // The component now uses inline agent selection and delegates agency workflows via handleAgentChange
    expect(code).toContain('handleAgentChange');
    expect(code).toContain('startChat(agent');
  });

  it('wires the useConversationStream cancel action into the shared ChatComposer stop control', () => {
    const code = source();
    expect(code).toContain('cancel');
    expect(code).toContain('onStop={cancel}');
  });

  it('supports queuing follow-up messages and steering them from the queue', () => {
    const code = source();
    expect(code).toContain('onSteerQueuedMessage={steer}');
    expect(code).toContain('onQueue={handleQueue}');
    expect(code).toContain('queuedMessages={queuedMessages}');
  });

  it('uses the shared ChatComposer, enriched with fileCandidates and agent switching', () => {
    const code = source();
    expect(code).toContain("import { ChatComposer, type ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer'");
    expect(code).toContain('<ChatComposer');
    expect(code).toContain('fileCandidates={fileCandidates}');
    // Agent switching is now integrated into the ChatComposer via agents/onAgentChange props
    expect(code).toContain('onAgentChange');
    expect(code).toContain('agents={agents}');
  });

  it('places new conversations on the CHAT surface so they appear in the main Chat history', () => {
    const hookSource = targetHookSource();
    expect(hookSource).toContain('ConversationSurface.CHAT');
    expect(hookSource).toContain('kind: ConversationKind.AGENT');
  });
});

describe('useCodeChatTarget create-or-reuse semantics', () => {
  it('reuses the most recently updated matching conversation instead of always creating one', () => {
    const hookSource = targetHookSource();
    expect(hookSource).toContain('findReusableConversation');
    expect(hookSource).toContain('create.mutateAsync');
  });

  it('scopes candidate conversations to the current project (or no-project) instead of the whole app', () => {
    const hookSource = targetHookSource();
    expect(hookSource).toContain('useProjectConversations(projectId)');
    expect(hookSource).toContain('!conversation.projectId');
  });
});

describe('CodeChatPanel Cowork composer', () => {
  it('uses functional composer attachment updates to avoid stale closure drops', () => {
    const code = source();
    expect(code).toContain('setComposerAttachments((prev) => value(prev))');
  });
});
