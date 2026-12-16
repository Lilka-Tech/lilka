import { describe, expect, it } from 'bun:test';
import { AgentMsg, type AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg';
import { ConversationPresentationProvider } from '@/client/lilka/contexts/ConversationPresentationContext';
import { ConversationReadabilityProvider } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { MessagesList } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

const BASE_AGENT_PROPS = {
  agentName: 'Atlas',
  agentColor: 'oklch(0.62 0.16 250)',
  agentAvatar: 'A',
};

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes(text));
}

describe('Chat stream and tool cards integration', () => {
  useClientDom();

  it('renders general/web, filesystem read, git, and workspace shell tools with smart activity summary and interactive disclosures', async () => {
    const parts: AgentMsgPart[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-web-1',
          name: 'web_search',
          input: JSON.stringify({ query: 'Bun happy-dom testing' }),
          out: JSON.stringify({ results: [{ title: 'Bun Test Runner', url: 'https://bun.sh/docs/cli/test' }] }),
          status: 'done',
          startedAt: '2026-12-16T10:00:00.000Z',
          completedAt: '2026-12-16T10:00:00.420Z',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-fetch-1',
          name: 'fetch_url',
          input: JSON.stringify({ url: 'https://bun.sh/docs/cli/test' }),
          out: JSON.stringify({ status: 200, body: 'Bun test documentation' }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-read-1',
          name: 'read_file',
          input: JSON.stringify({ path: '/repo/src/server/app.ts', startLine: 10, endLine: 40 }),
          out: JSON.stringify({ content: 'export const appVersion = "2.0.0";' }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-git-status',
          name: 'git_status',
          input: JSON.stringify({ path: '/repo' }),
          out: JSON.stringify({ branch: 'feat/tests', modified: ['src/server/app.ts'], clean: false }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-git-branch',
          name: 'git_branch',
          input: JSON.stringify({ name: 'feat/tests' }),
          out: JSON.stringify({ current: 'feat/tests', branches: ['main', 'feat/tests'] }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-git-commit',
          name: 'git_commit',
          input: JSON.stringify({ message: 'test: add client integration suites' }),
          out: JSON.stringify({ sha: 'a1b2c3d', committed: true }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-shell-1',
          name: 'run_command',
          acpKind: 'execute',
          input: JSON.stringify({ command: 'bun test test/integration/client/lilka' }),
          out: JSON.stringify({ exitCode: 0, stdout: '5 pass, 0 fail' }),
          status: 'done',
          startedAt: '2026-12-16T10:00:01.000Z',
          completedAt: '2026-12-16T10:00:02.500Z',
          logs: ['[stdout] running 5 tests', '[stdout] 5 pass, 0 fail'],
          children: [
            {
              id: 'tc-child-1',
              name: 'read_file',
              input: JSON.stringify({ path: 'src/client/lilka/App.tsx' }),
              out: 'export function App() {}',
              status: 'done',
            },
          ],
        },
      },
      { type: 'text', text: 'All workspace checks passed cleanly.' },
    ];

    const view = await renderWithProviders(<AgentMsg {...BASE_AGENT_PROPS} body="" parts={parts} executionKey="exec-multi-tools" />);

    expect(view.container.textContent).toContain('All workspace checks passed cleanly.');

    // Consecutive non-promoted tool calls collapse into a ChainOfThought activity dropdown.
    const activityTrigger = view.container.querySelector<HTMLButtonElement>('button[aria-controls][aria-expanded="false"]');
    expect(activityTrigger).not.toBeNull();
    expect(activityTrigger?.textContent).toContain('Read 1 file');
    expect(activityTrigger?.textContent).toContain('1 search');
    expect(activityTrigger?.textContent).toContain('Ran 1 command');
    expect(activityTrigger?.textContent).toContain('1 web lookup');
    expect(activityTrigger?.textContent).toContain('3 actions');

    // Expand the activity dropdown to inspect individual tool cards.
    await view.click(activityTrigger!);
    expect(activityTrigger?.getAttribute('aria-expanded')).toBe('true');

    const webCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-web-1"]');
    const fetchCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-fetch-1"]');
    const readCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-read-1"]');
    const gitStatusCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-git-status"]');
    const gitBranchCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-git-branch"]');
    const gitCommitCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-git-commit"]');
    const shellCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-shell-1"]');

    expect(webCard).not.toBeNull();
    expect(webCard?.textContent).toContain('Bun happy-dom testing');
    expect(webCard?.textContent).toContain('420ms');
    expect(webCard?.textContent).toContain('Done');
    expect(fetchCard?.textContent).toContain('https://bun.sh/docs/cli/test');

    expect(readCard?.textContent).toContain('src/server/app.ts (L10–40)');
    expect(gitStatusCard?.textContent).toContain('Git Status');
    expect(gitBranchCard?.textContent).toContain('Git Branch');
    expect(gitCommitCard?.textContent).toContain('Git Commit');
    expect(shellCard?.textContent).toContain('Run Shell');
    expect(shellCard?.textContent).toContain('bun test test/integration/client/lilka');
    expect(shellCard?.textContent).toContain('1.5s');

    // Expanding the shell tool reveals its terminal logs, nested code-mode child tool, and input/output payloads.
    const shellHeader = shellCard?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    expect(shellHeader).not.toBeNull();
    await view.click(shellHeader!);
    expect(shellHeader?.getAttribute('aria-expanded')).toBe('true');
    expect(shellCard?.textContent).toContain('[stdout] 5 pass, 0 fail');
    expect(shellCard?.querySelector('[data-tool-call-id="tc-child-1"]')).not.toBeNull();

    // Expanding git_commit reveals its structured output payload.
    const commitHeader = gitCommitCard?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    await view.click(commitHeader!);
    expect(gitCommitCard?.textContent).toContain('a1b2c3d');
  });

  it('promotes filesystem edit/write and git unified diff tools into collapsible FileEditDiffCard views with inline emphasis', async () => {
    const parts: AgentMsgPart[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-edit-1',
          name: 'edit_file',
          input: JSON.stringify({
            path: '/workspace/src/server/auth/token.ts',
            old_string: 'const timeoutMs = 1000;\nexport const mode = "legacy";',
            new_string: 'const timeoutMs = 5000;\nexport const mode = "strict";',
          }),
          out: JSON.stringify({ ok: true }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-write-1',
          name: 'write_file',
          input: JSON.stringify({
            path: '/workspace/src/client/lilka/NewBanner.tsx',
            content: 'export function NewBanner() {\n  return <p>Ready</p>;\n}',
          }),
          out: JSON.stringify({ written: true }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-git-diff-1',
          name: 'git_diff',
          input: JSON.stringify({ path: 'src/server/config.ts' }),
          out: JSON.stringify({
            diff: [
              '--- a/src/server/config.ts',
              '+++ b/src/server/config.ts',
              '@@ -1,3 +1,3 @@',
              ' export const PORT = 3000;',
              '-export const RETRIES = 1;',
              '+export const RETRIES = 3;',
            ].join('\n'),
          }),
          status: 'done',
        },
      },
    ];

    const view = await renderWithProviders(<AgentMsg {...BASE_AGENT_PROPS} body="" parts={parts} />);

    const diffCards = [...view.container.querySelectorAll<HTMLElement>('[data-file-edit-diff-card="true"]')];
    expect(diffCards).toHaveLength(3);

    // 1. edit_file diff card with TS badge, +2/-2 counts, add/remove code lines and inline <mark> emphasis.
    const editCard = diffCards[0]!;
    expect(editCard.textContent).toContain('TS');
    expect(editCard.textContent).toContain('src/server/auth/token.ts');
    expect(editCard.textContent).toContain('+2');
    expect(editCard.textContent).toContain('-2');
    expect(editCard.querySelectorAll('code[data-kind="remove"]')).toHaveLength(2);
    expect(editCard.querySelectorAll('code[data-kind="add"]')).toHaveLength(2);
    expect(editCard.querySelectorAll('mark').length).toBeGreaterThan(0);

    // Collapsing the diff card hides its diff section and updates aria-expanded.
    const editToggle = editCard.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
    expect(editToggle).not.toBeNull();
    await view.click(editToggle!);
    expect(editToggle?.getAttribute('aria-expanded')).toBe('false');
    expect(editCard.querySelector('section')).toBeNull();

    // Re-expanding restores the diff hunks.
    await view.click(editToggle!);
    expect(editToggle?.getAttribute('aria-expanded')).toBe('true');
    expect(editCard.querySelector('section')).not.toBeNull();

    // 2. write_file diff card shows TSX badge and pure additions.
    const writeCard = diffCards[1]!;
    expect(writeCard.textContent).toContain('TSX');
    expect(writeCard.textContent).toContain('src/client/lilka/NewBanner.tsx');
    expect(writeCard.textContent).toContain('+3');
    expect(writeCard.querySelectorAll('code[data-kind="add"]')).toHaveLength(3);

    // 3. git_diff unified patch renders context, removed, and added lines.
    const gitDiffCard = diffCards[2]!;
    expect(gitDiffCard.textContent).toContain('src/server/config.ts');
    expect(gitDiffCard.querySelectorAll('code[data-kind="context"]')).toHaveLength(1);
    expect(gitDiffCard.querySelectorAll('code[data-kind="remove"]')).toHaveLength(1);
    expect(gitDiffCard.querySelectorAll('code[data-kind="add"]')).toHaveLength(1);
  });

  it('renders reasoning blocks (collapsed when finished, open while streaming) and toggles visibility on click', async () => {
    const completedParts: AgentMsgPart[] = [
      { type: 'reasoning', text: 'First verify the auth guard before touching the router.', isActive: false },
      { type: 'text', text: 'Guard verified.' },
    ];

    const view = await renderWithProviders(<AgentMsg {...BASE_AGENT_PROPS} body="" parts={completedParts} />);

    const reasoningRoot = view.container.querySelector<HTMLElement>('[data-reasoning-part]');
    expect(reasoningRoot).not.toBeNull();
    const trigger = reasoningRoot?.querySelector<HTMLButtonElement>('button[aria-expanded]');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(view.container.textContent).not.toContain('First verify the auth guard');

    await view.click(trigger!);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    expect(view.container.textContent).toContain('First verify the auth guard before touching the router.');

    // Active streaming reasoning opens automatically.
    await view.rerender(
      <AgentMsg {...BASE_AGENT_PROPS} body="" isStreaming parts={[{ type: 'reasoning', text: 'Inspecting migration history now...', isActive: true }]} />,
    );

    const streamingReasoning = view.container.querySelector<HTMLElement>('[data-reasoning-part]');
    expect(streamingReasoning?.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
    expect(view.container.textContent).toContain('Inspecting migration history now...');
  });

  it('renders delegation cards and subagent delivery receipts with links to isolated sessions', async () => {
    const parts: AgentMsgPart[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-delegate-1',
          name: 'delegate_to_project',
          input: JSON.stringify({ projectId: 'proj-ops', request: 'Run release smoke verification' }),
          out: JSON.stringify({
            __lilka_render: 'delegation',
            projectId: 'proj-ops',
            projectName: 'Ops Release',
            conversationId: 'conv-12345678-abcd',
            request: 'Run release smoke verification',
            status: 'running',
          }),
          status: 'done',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-subagent-msg',
          name: 'message_subagent',
          input: JSON.stringify({ targetConversationId: 'sub-conv-9', message: 'Check failing schema test' }),
          out: JSON.stringify({
            durableReceipt: true,
            receiptId: 'rcpt-1',
            sourceMessageId: 'msg-src-1',
            messageId: 'msg-dst-1',
            deliveryStatus: 'received',
            executionStatus: 'completed',
            text: 'Schema test passed after fixture sync.',
            conversationMessage: {
              sourceConversationId: 'conv-main',
              sourceConversationTitle: 'Main Thread',
              targetConversationId: 'sub-conv-9',
              targetConversationTitle: 'QA Reviewer',
              message: 'Check failing schema test',
            },
          }),
          status: 'done',
        },
      },
    ];

    const view = await renderWithProviders(<AgentMsg {...BASE_AGENT_PROPS} body="" parts={parts} projectId="proj-main" />);

    // Subagent delivery receipt renders directly in the message stream.
    const receipt = view.container.querySelector<HTMLElement>('[data-testid="subagent-delivery-receipt"]');
    expect(receipt).not.toBeNull();
    expect(receipt?.getAttribute('data-execution-status')).toBe('completed');
    expect(receipt?.textContent).toContain('Schema test passed after fixture sync.');
    expect(view.container.textContent).toContain('Check failing schema test');

    // Expand activity dropdown and then the delegation tool call to inspect the DelegationCardPreview link.
    const activityTrigger = view.container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    await view.click(activityTrigger!);

    const delegateCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-delegate-1"]');
    const delegateHeader = delegateCard?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    await view.click(delegateHeader!);

    expect(delegateCard?.textContent).toContain('Ops Release');
    expect(delegateCard?.textContent).toContain('Run release smoke verification');
    expect(delegateCard?.textContent).toContain('running');
    const sessionLink = delegateCard?.querySelector<HTMLAnchorElement>('a[href]');
    expect(sessionLink?.getAttribute('href')).toBe('/projects/proj-ops/work?conversation=conv-12345678-abcd');
  });

  it('mounts real SecretRequestCard over tRPC handlers, saves scoped secrets, invalidates status, and notifies continuation', async () => {
    const savedStore = new Set<string>(['EXISTING_TOKEN']);
    const continuedReplies: string[] = [];

    const secretMarker = {
      __lilka_render: 'secret_request',
      scope: 'project',
      projectId: 'proj-sec',
      targetPath: '/repo/.agents/.env',
      title: 'Configure Stripe & Webhook Keys',
      reason: 'Required to run payment integration checks.',
      items: [
        { key: 'EXISTING_TOKEN', label: 'Existing Token', required: true },
        { key: 'STRIPE_API_KEY', label: 'Stripe API Key', description: 'Live or test restricted key', required: true },
        { key: 'WEBHOOK_SECRET', label: 'Webhook Secret', required: false },
      ],
      alreadyConfigured: ['EXISTING_TOKEN'],
      missing: ['STRIPE_API_KEY', 'WEBHOOK_SECRET'],
      status: 'awaiting_user',
    };

    const parts: AgentMsgPart[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-secrets-1',
          name: 'request_secrets',
          input: JSON.stringify({ scope: 'project', keys: ['EXISTING_TOKEN', 'STRIPE_API_KEY', 'WEBHOOK_SECRET'] }),
          out: JSON.stringify(secretMarker),
          status: 'done',
        },
      },
    ];

    const view = await renderWithProviders(
      <AgentMsg
        {...BASE_AGENT_PROPS}
        body=""
        parts={parts}
        projectId="proj-sec"
        onA2uiUserMessage={(text) => {
          continuedReplies.push(text);
        }}
      />,
      {
        trpcHandlers: {
          'localSecretRouter.queryScopedSecretsStatus': (input: { names: string[] }) => ({
            configuredNames: input.names.filter((name) => savedStore.has(name)),
            targetPath: '/repo/.agents/.env',
          }),
          'localSecretRouter.saveScopedSecrets': (input: { scope: string; projectId?: string; entries: Array<{ name: string; value: string }> }) => {
            for (const entry of input.entries) {
              savedStore.add(entry.name);
            }
            return { savedNames: input.entries.map((entry) => entry.name) };
          },
        },
      },
    );

    const card = view.container.querySelector<HTMLElement>('[data-secret-request-card="true"]');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-complete')).toBe('false');
    expect(card?.textContent).toContain('Configure Stripe & Webhook Keys');
    expect(card?.textContent).toContain('.agents/.env');

    // Secret inputs start masked as type="password" and can be revealed.
    const stripeInput = view.container.querySelector<HTMLInputElement>('input[aria-label="STRIPE_API_KEY"]');
    expect(stripeInput?.type).toBe('password');

    // Submit button stays disabled until required missing key is filled.
    const submitBtn = card?.querySelector<HTMLButtonElement>('button[type="submit"]');
    expect(submitBtn?.disabled).toBe(true);

    await view.type(stripeInput!, 'sk_test_super_secret_987654321');
    expect(submitBtn?.disabled).toBe(false);

    await view.click(submitBtn!);

    await view.waitFor(() => {
      expect(card?.getAttribute('data-complete')).toBe('true');
    });

    // Mutation was sent directly with the secret, status query was invalidated/refetched, and continuation message fired without leaking the value.
    const saveCall = view.trpcCalls.find((call) => call.path === 'localSecretRouter.saveScopedSecrets');
    expect(saveCall).toEqual({
      type: 'mutation',
      path: 'localSecretRouter.saveScopedSecrets',
      input: {
        scope: 'project',
        projectId: 'proj-sec',
        entries: [{ name: 'STRIPE_API_KEY', value: 'sk_test_super_secret_987654321' }],
      },
    });
    const statusQueries = view.trpcCalls.filter((call) => call.path === 'localSecretRouter.queryScopedSecretsStatus');
    expect(statusQueries.length).toBeGreaterThanOrEqual(2);
    expect(continuedReplies).toHaveLength(1);
    expect(continuedReplies[0]).toContain('STRIPE_API_KEY');
    expect(continuedReplies[0]).not.toContain('sk_test_super_secret_987654321');
    expect(view.container.textContent).not.toContain('sk_test_super_secret_987654321');
  });

  it('redacts sensitive credentials in tool payloads and surfaces error, denied, awaiting-approval, and running status chips', async () => {
    const leakedApiKey = 'sk-proj-abc1234567890XYZ';
    const leakedBearer = 'Bearer tok_live_sensitive_value_999';

    const parts: AgentMsgPart[] = [
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-err-1',
          name: 'fetch_url',
          input: JSON.stringify({
            url: 'https://api.example.test/v1/billing',
            apiKey: leakedApiKey,
            authorization: leakedBearer,
          }),
          out: JSON.stringify({
            error: `Upstream rejected ${leakedApiKey} with 401`,
          }),
          status: 'error',
          errorMessage: `Request failed using ${leakedApiKey}`,
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-denied-1',
          name: 'run_command',
          input: JSON.stringify({ command: 'rm -rf /important' }),
          status: 'denied',
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-approval-1',
          name: 'deploy_release',
          input: JSON.stringify({ environment: 'production' }),
          awaitingConfirmation: true,
        },
      },
      {
        type: 'tool-call',
        toolCall: {
          id: 'tc-running-1',
          name: 'grep_search',
          input: JSON.stringify({ query: 'createTrpcStubLink' }),
          status: 'running',
        },
      },
    ];

    const view = await renderWithProviders(<AgentMsg {...BASE_AGENT_PROPS} body="" parts={parts} executionError="Tool execution interrupted" />);

    // Execution error alert is surfaced cleanly.
    const alert = view.container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Tool execution interrupted');

    // Error tool shows redacted preview before expansion and never leaks raw credentials.
    const errorCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-err-1"]');
    expect(errorCard?.getAttribute('data-tool-error')).toBe('true');
    expect(errorCard?.textContent).toContain('Error');
    expect(errorCard?.textContent).toContain('[REDACTED]');
    expect(view.container.textContent).not.toContain(leakedApiKey);
    expect(view.container.textContent).not.toContain('tok_live_sensitive_value_999');

    // Expanding error tool still keeps input and output fully redacted.
    const errorHeader = errorCard?.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    await view.click(errorHeader!);
    expect(errorCard?.textContent).toContain('[REDACTED]');
    expect(errorCard?.textContent).not.toContain(leakedApiKey);
    expect(errorCard?.textContent).not.toContain('tok_live_sensitive_value_999');

    // Denied, awaiting approval, and running status chips render distinctly.
    const deniedCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-denied-1"]');
    const approvalCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-approval-1"]');
    const runningCard = view.container.querySelector<HTMLElement>('[data-tool-call-id="tc-running-1"]');

    expect(deniedCard?.getAttribute('data-tool-error')).toBe('true');
    expect(deniedCard?.textContent).toContain('Denied');
    expect(approvalCard?.textContent).toContain('Awaiting approval');
    expect(runningCard?.textContent).toContain('Running');
  });

  it('mounts real MessagesList with persisted history, agency flow strip, and active streaming ghost turn', async () => {
    const inspectedIds: Array<string | undefined> = [];

    const conversation = {
      id: 'conv-1',
      projectId: 'proj-1',
      kind: 'agency',
      targetId: 'line-1',
      targetName: 'Release Line',
      title: 'Ship v2.4',
      createdAt: '2026-12-16T09:00:00.000Z',
      updatedAt: '2026-12-16T09:02:00.000Z',
      messages: [
        {
          id: 'msg-u1',
          role: 'user',
          content: 'Audit the checkout diff and verify tests.',
          createdAt: '2026-12-16T09:00:00.000Z',
        },
        {
          id: 'msg-a1',
          role: 'assistant',
          content: 'Diff audited and 12 checks passed.',
          lifecycleStatus: 'completed',
          createdAt: '2026-12-16T09:01:00.000Z',
          providerMetadata: {
            agent: { id: 'agent-qa', name: 'QA Reviewer' },
          },
          toolCalls: [
            {
              id: 'persisted-tc-1',
              name: 'read_file',
              input: JSON.stringify({ path: 'src/server/checkout.ts' }),
              output: JSON.stringify({ lines: 120 }),
            },
          ],
        },
      ],
    } as unknown as ConversationResponse;

    const streaming: ConversationStreamingState = {
      runId: 'run-live-1',
      text: 'Finalizing release checklist...',
      reasoning: 'Cross-checking deployment notes',
      parts: [
        { type: 'reasoning', text: 'Cross-checking deployment notes', isActive: true },
        {
          type: 'tool-call',
          toolCall: {
            id: 'live-tc-1',
            name: 'run_command',
            input: JSON.stringify({ command: 'bun run typecheck' }),
            status: 'running',
          },
        },
        { type: 'text', text: 'Finalizing release checklist...' },
      ],
      toolCalls: [
        {
          id: 'live-tc-1',
          toolName: 'run_command',
          args: { command: 'bun run typecheck' },
          status: 'running',
        } as unknown as ConversationStreamingState['toolCalls'][number],
      ],
      agencySteps: [
        { name: 'Planner', status: 'done' },
        { name: 'QA Reviewer', status: 'run' },
        { name: 'Publisher', status: 'pending' },
      ] as unknown as ConversationStreamingState['agencySteps'],
      awaitingUserPrompt: false,
      contextCheckpoints: [],
    } as unknown as ConversationStreamingState;

    const view = await renderWithProviders(
      <ConversationPresentationProvider principal="test-user">
        <ConversationReadabilityProvider principal="test-user">
          <MessagesList
            conversation={conversation}
            streaming={streaming}
            agencySteps={['Planner', 'QA Reviewer', 'Publisher']}
            onInspectActivity={(messageId) => {
              inspectedIds.push(messageId);
            }}
          />
        </ConversationReadabilityProvider>
      </ConversationPresentationProvider>,
    );

    const logRegion = view.container.querySelector('[role="log"]');
    expect(logRegion).not.toBeNull();
    expect(view.container.textContent).toContain('Audit the checkout diff and verify tests.');
    expect(view.container.textContent).toContain('Diff audited and 12 checks passed.');
    expect(view.container.textContent).toContain('Planner');
    expect(view.container.textContent).toContain('QA Reviewer');
    expect(view.container.textContent).toContain('Publisher');
    expect(view.container.textContent).toContain('Finalizing release checklist...');
    expect(view.container.textContent).toContain('Cross-checking deployment notes');
    expect(view.container.querySelector('[data-tool-call-id="live-tc-1"]')).not.toBeNull();

    // Clicking the Inspect Activity button on the completed assistant message invokes callback with its messageId.
    const inspectBtn = findButtonByText(view.container, 'Inspect');
    expect(inspectBtn).toBeDefined();
    await view.click(inspectBtn!);
    expect(inspectedIds).toEqual(['msg-a1']);
  });
});
