import { describe, expect, it } from 'bun:test';
import {
  DOTAGENTS_SCHEMA_VERSION,
  extractSkillToolSpecs,
  formatDotAgentsBackendEntry,
  isValidDotAgentsSlug,
  omitDefaults,
  parseAgencyYaml,
  parseAgentMarkdown,
  parseChatMarkdown,
  parseCommandMarkdown,
  parseDotAgentsBackendEntry,
  parseHookYaml,
  parseMcpYaml,
  parseScopedRef,
  parseSkillMarkdown,
  parseSkillToolYaml,
  parseTaskCommentsMarkdown,
  parseTaskMarkdown,
  parseTemplateMarkdown,
  parseToolYaml,
  parseTriggerYaml,
  resolveUniqueFolderName,
  serializeAgencyYaml,
  serializeAgentMarkdown,
  serializeChatMarkdown,
  serializeCommandMarkdown,
  serializeHookYaml,
  serializeMcpYaml,
  serializeSkillMarkdown,
  serializeSkillToolYaml,
  serializeTaskCommentsMarkdown,
  serializeTaskMarkdown,
  serializeTemplateMarkdown,
  serializeToolYaml,
  serializeTriggerYaml,
  toDotAgentsSlug,
  toTitleSlug,
} from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

describe('DotAgents v0 shared slugs, codecs, precedence, and vendor-neutral schemas', () => {
  it('normalizes slugs, titles, scoped refs, and resolves _2/_3 collisions', () => {
    expect(toDotAgentsSlug('Code Reviewer Pro!')).toBe('code-reviewer-pro');
    expect(toDotAgentsSlug('Migração de Faturamento (v2)')).toBe('migracao-de-faturamento-v2');
    expect(toTitleSlug('  Primeira linha\nSegunda linha  ')).toBe('primeira-linha');
    expect(toTitleSlug('')).toBe('sem-titulo');
    expect(isValidDotAgentsSlug('code-reviewer')).toBe(true);
    expect(isValidDotAgentsSlug('chat_2')).toBe(false);
    expect(isValidDotAgentsSlug('chat_2', { allowCollisionSuffix: true })).toBe(true);

    expect(resolveUniqueFolderName('migracao-dotagents', [])).toBe('migracao-dotagents');
    expect(resolveUniqueFolderName('migracao-dotagents', ['migracao-dotagents'])).toBe('migracao-dotagents_2');
    expect(resolveUniqueFolderName('migracao-dotagents', ['migracao-dotagents', 'migracao-dotagents_2'])).toBe('migracao-dotagents_3');

    expect(parseScopedRef('code-reviewer')).toEqual({ scope: null, slug: 'code-reviewer' });
    expect(parseScopedRef('global:code-reviewer')).toEqual({ scope: 'user', slug: 'code-reviewer' });
    expect(parseScopedRef('project:architect')).toEqual({ scope: 'project', slug: 'architect' });
    expect(parseScopedRef('subproject:billing')).toEqual({ scope: 'subproject', slug: 'billing' });
  });

  it('omits defaults cleanly while preserving non-default nested values', () => {
    const pruned = omitDefaults(
      {
        type: 'internal',
        context: { strategy: 'sliding_window', generative_ui: true },
        parameters: { temperature: 0.2, top_p: null },
        emptyList: [],
      },
      {
        type: 'internal',
        context: { strategy: 'sliding_window', generative_ui: true },
        parameters: { temperature: null, top_p: null },
        emptyList: [],
      },
    );
    expect(pruned).toEqual({ parameters: { temperature: 0.2 } });
  });

  it('round-trips AGENT.md with allow/deny, Omit-on-Default, and passthrough of unknown keys', () => {
    const existingWithCustom = `---
# Keep this comment
schema: 1
name: Old Name
third_party_flag: preserved
---

Old prompt
`;

    const serialized = serializeAgentMarkdown(
      {
        frontmatter: {
          schema: DOTAGENTS_SCHEMA_VERSION,
          name: 'Code Reviewer',
          description: 'Reviews pull requests.',
          type: AgentType.INTERNAL,
          models: ['anthropic/claude-sonnet-4-5', { acp: 'claude-code', options: { mode: 'plan' } }],
          parameters: { temperature: 0.2, top_p: null, reasoning_effort: 0.8 },
          context: {
            strategy: AgentContextStrategy.COMPACTION,
            inject_skill_markdown: true,
            inject_project_memory: true,
            inject_user_memory: false,
            inject_knowledge: true,
            generative_ui: true,
          },
          capabilities: {
            tools: { mode: AgentCapabilityMode.DISCOVERY, execution: ToolExecutionMode.SYNC, allow: ['file_read'], deny: ['run_shell'] },
            skills: { mode: AgentCapabilityMode.DISCOVERY, allow: ['security-review'], deny: [] },
            mcps: { mode: AgentCapabilityMode.DISCOVERY, allow: ['github'], deny: ['github/delete_repo'] },
            advisors: [
              {
                agent: 'security-auditor',
                control: 'consult',
                purpose: 'Audit auth boundaries',
                limits: { max_calls: 3, max_depth: 2, timeout_ms: 60_000, max_output_tokens: 2048 },
              },
            ],
            knowledge: ['architecture-docs'],
          },
          default_responses: [{ id: 'approve', label: 'Approve', text: 'LGTM' }],
          io_profile: './io-profile.yaml',
        },
        systemPrompt: 'You are a senior engineer reviewing PRs.',
      },
      existingWithCustom,
    );

    expect(serialized).toContain('# Keep this comment');
    expect(serialized).toContain('third_party_flag: preserved');
    expect(serialized).not.toContain('type: internal');
    expect(serialized).not.toContain('inject_skill_markdown:');

    const parsed = parseAgentMarkdown(serialized);
    expect(parsed.frontmatter.name).toBe('Code Reviewer');
    expect(parsed.frontmatter.third_party_flag).toBe('preserved');
    expect(parsed.frontmatter.capabilities?.tools?.deny).toEqual(['run_shell']);
    expect(parsed.systemPrompt).toBe('You are a senior engineer reviewing PRs.');

    expect(parseDotAgentsBackendEntry('anthropic/claude-sonnet-4-5')).toEqual({
      kind: 'model',
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
    });
    expect(parseDotAgentsBackendEntry('acp/claude-code')).toEqual({ kind: 'acp', acp: 'claude-code' });
    expect(formatDotAgentsBackendEntry({ kind: 'acp', acp: 'claude-code', options: { mode: 'plan' } })).toEqual({
      acp: 'claude-code',
      options: { mode: 'plan' },
    });
  });

  it('round-trips agency.yaml with participants, permissions, and steps', () => {
    const yaml = serializeAgencyYaml({
      schema: 1,
      name: 'Feature Delivery',
      description: 'End-to-end delivery',
      entry: 'plan',
      participants: [{ agent: 'architect' }, { agent: 'code-reviewer' }],
      permissions: {
        tools: { allow: ['read_file'], deny: ['rm_rf'] },
      },
      cloud_enabled: true,
      output: { format: OutputFormat.MD, path: null },
      steps: [
        { id: 'plan', name: 'Plan', kind: 'normal', agent: 'architect', next: ['review'], max_retries: 3 },
        {
          id: 'review',
          name: 'Review',
          kind: 'quality_gate',
          next: ['done', 'failed'],
          parallel_children: [
            { id: 'code-review', name: 'Code Review', agent: 'code-reviewer', max_retries: 1 },
            { id: 'sec-review', name: 'Security Review', agent: 'security-auditor', max_retries: 1 },
          ],
        },
        { id: 'done', name: 'Done', kind: 'final', next: [] },
        { id: 'failed', name: 'Failed', kind: 'fail', next: [] },
      ],
    });

    expect(yaml).not.toContain('cloud_enabled:');
    expect(yaml).not.toContain('version:');
    const parsed = parseAgencyYaml(yaml);
    expect(parsed.name).toBe('Feature Delivery');
    expect(parsed.participants?.map((p) => p.agent)).toEqual(['architect', 'code-reviewer']);
    expect(parsed.permissions?.tools?.deny).toEqual(['rm_rf']);
    expect(parsed.steps).toHaveLength(4);
  });

  it('round-trips single-file Markdown chats, step-grouped tasks, comments, mcp.yaml, skill tool.yaml, and portable tools', () => {
    const chatRaw = serializeChatMarkdown({
      frontmatter: {
        schema: 2,
        title: 'Migração DotAgents',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        pinned: true,
        archived: false,
        parent_history_access: true,
        transitions: [],
        compactions: [],
        created_at: '2026-11-23T08:00:00Z',
        updated_at: '2026-11-23T08:10:00Z',
      },
      sessionContext: 'Initial static session context',
      messages: [
        {
          v: 1,
          op: 'message',
          seq: 1,
          id: 'm-1',
          role: MessageRole.USER,
          author: 'Caleul',
          lifecycle: 'completed',
          content: 'Olá!',
          created_at: '2026-11-23T08:01:00Z',
        },
        {
          v: 1,
          op: 'message',
          seq: 2,
          id: 'm-2',
          role: MessageRole.ASSISTANT,
          agent: 'architect',
          lifecycle: 'completed',
          content: 'Pronto.',
          created_at: '2026-11-23T08:02:00Z',
        },
      ],
    });
    const chat = parseChatMarkdown(chatRaw);
    expect(chat.frontmatter.pinned).toBe(true);
    expect(chat.sessionContext).toBe('Initial static session context');
    expect(chat.messages).toHaveLength(2);
    const secondMsg = chat.messages?.[1];
    expect(secondMsg?.op === 'message' ? secondMsg.content : '').toBe('Pronto.');

    const taskRaw = serializeTaskMarkdown({
      frontmatter: {
        schema: 2,
        title: 'Implementar Faturamento',
        type: TaskType.AGENCY,
        status: TaskStatus.COMPLETED,
        completed_steps: ['plan', 'done'],
        step_executions: [{ step: 'plan', agent: 'architect', status: 'completed' }],
        attachments: [],
        compactions: [],
        created_at: '2026-11-23T09:00:00Z',
        updated_at: '2026-11-23T09:30:00Z',
      },
      input: 'Criar endpoint hexagonal.',
      output: 'Implementado.',
      finalReport: '18 testes verdes.',
      messages: [
        {
          v: 1,
          op: 'message',
          seq: 1,
          id: 't-m-1',
          role: MessageRole.ASSISTANT,
          step: 'plan',
          agent: 'architect',
          lifecycle: 'completed',
          content: 'Plano aprovado.',
          created_at: '2026-11-23T09:05:00Z',
        },
      ],
    });
    const task = parseTaskMarkdown(taskRaw);
    expect(task.input).toBe('Criar endpoint hexagonal.');
    expect(task.output).toBe('Implementado.');
    expect(task.finalReport).toBe('18 testes verdes.');
    expect(task.messages).toHaveLength(1);
    const taskMsg = task.messages?.[0];
    expect(taskMsg?.op === 'message' ? taskMsg.step : null).toBe('plan');
    expect(taskMsg?.op === 'message' ? taskMsg.agent : null).toBe('architect');

    const commentsRaw = serializeTaskCommentsMarkdown({
      frontmatter: { schema: 2, task: 'implementar-faturamento', agency: 'delivery' },
      comments: [
        {
          v: 1,
          id: 'c-1',
          author_type: 'agent',
          author_name: 'Architect',
          step: 'plan',
          body: 'Latência OK.',
          created_at: '2026-11-23T09:10:00Z',
        },
      ],
    });
    const commentsDoc = parseTaskCommentsMarkdown(commentsRaw);
    expect(commentsDoc.comments).toHaveLength(1);
    expect(commentsDoc.comments[0]?.body).toBe('Latência OK.');

    const mcp = parseMcpYaml(
      serializeMcpYaml({
        schema: 1,
        servers: {
          github: { transport: McpTransport.STREAMABLE_HTTP, url: 'http://127.0.0.1:4319/mcp', timeout_ms: 15_000 },
        },
      }),
    );
    expect(mcp.servers.github?.transport).toBe(McpTransport.STREAMABLE_HTTP);
    expect(mcp.servers.github?.timeout_ms).toBe(15_000);

    const skillTool = parseSkillToolYaml(
      serializeSkillToolYaml({
        version: 1,
        tool: {
          name: 'deploy_status',
          kind: 'skill_script',
          script: 'scripts/check.ts',
          runner: 'bun',
          description: 'Check deploy status',
          tags: ['ops'],
          requires_approval: false,
          env_file: '.env',
          env_example_file: '.env.example',
          parameters: { type: 'object', properties: {} },
        },
      }),
    );
    expect(extractSkillToolSpecs(skillTool)[0]?.name).toBe('deploy_status');

    const skill = parseSkillMarkdown(
      serializeSkillMarkdown({
        frontmatter: { name: 'deploy', description: 'Deploy guide', globs: ['infra/**'], triggers: ['deploy-prod'], requires: ['AWS_PROFILE'] },
        body: '## Como Fazer\nRun deploy.',
      }),
    );
    expect(skill.frontmatter.globs).toEqual(['infra/**']);

    const cmd = parseCommandMarkdown(
      serializeCommandMarkdown({ frontmatter: { schema: 1, name: 'Review', description: 'PR review' }, inputTemplate: 'Review {{branch}}' }),
    );
    expect(cmd.inputTemplate).toBe('Review {{branch}}');

    const tpl = parseTemplateMarkdown(
      serializeTemplateMarkdown({ frontmatter: { schema: 1, name: 'Bug Hunt', agent: 'debugger' }, starterPrompt: 'Investigate bug' }),
    );
    expect(tpl.frontmatter.agent).toBe('debugger');

    const hook = parseHookYaml(
      serializeHookYaml({
        schema: 1,
        name: 'Pre Edit',
        event: 'tool_calling_before',
        scope: 'project',
        resolution: 'compose',
        enabled: true,
        order: 0,
        steps: [
          {
            name: 'echo',
            enabled: true,
            parallel: false,
            on_failure: { kind: 'continue' },
            action: { kind: 'command', argv: ['echo', 'ok'], cwd: 'project', timeout_ms: 30_000, output_limit: 1_000_000 },
          },
        ],
      }),
    );
    expect(hook.event).toBe('tool_calling_before');
    expect(hook.steps[0]?.action.kind).toBe('command');

    const trigger = parseTriggerYaml(
      serializeTriggerYaml({
        schema: 1,
        name: 'Nightly',
        type: TriggerType.CRON,
        enabled: true,
        target: { agency: 'qa-suite' },
        schedule: { cron: '0 3 * * *', run_once: false },
      }),
    );
    expect(trigger.type).toBe(TriggerType.CRON);

    const toolYaml = serializeToolYaml({
      schema: 1,
      kind: 'http',
      name: 'Jira',
      runtime_name: 'jira_get',
      description: 'Fetch Jira',
      tags: ['jira'],
      version: '1.0.0',
      requires_approval: false,
      input_schema: { type: 'object', properties: {} },
      executor: { type: 'http', method: 'GET', url: 'https://example.com' },
      x_lilka_legacy: 'must-be-stripped',
    });
    expect(toolYaml).not.toContain('x_lilka_');
    const tool = parseToolYaml(toolYaml);
    expect(tool.runtime_name).toBe('jira_get');
  });
});
