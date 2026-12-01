import { describe, expect, it } from 'bun:test';
import {
  type DotAgentsTaskDocument,
  formatTaskAsZedMarkdown,
  parseTaskMarkdown,
  serializeTaskMarkdown,
  TASK_MARKDOWN_SCHEMA_VERSION,
} from '@/server/shared/dotagents';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

describe('DotAgents Task Markdown Codec (Zed-style v3 + Inline Comments)', () => {
  const now = '2026-11-25T10:30:00.000Z';

  it('round-trips a v3 task in Zed chronological flow with multiple agents, thinking, tools, output, final report, and inline comments (no # Steps)', () => {
    const doc: DotAgentsTaskDocument = {
      frontmatter: {
        schema: TASK_MARKDOWN_SCHEMA_VERSION,
        title: 'Implementar cache distribuido',
        type: TaskType.AGENCY,
        status: TaskStatus.COMPLETED,
        completed_steps: ['plan', 'review'],
        step_executions: [
          {
            step: 'Plan',
            step_slug: 'plan',
            agent: 'Architect',
            agent_slug: 'architect',
            status: 'completed',
            input: 'Definir arquitetura de cache',
            output: 'Plano aprovado',
          },
        ],
        attachments: [],
        compactions: [],
        created_at: now,
        updated_at: now,
      },
      input: 'Implementar cache distribuido com TTL de 5 minutos para o catalogo.',
      output: 'Cache Redis + invalidacao por evento entregues.',
      finalReport: 'Latencia p99 reduzida de 120ms para 11ms.',
      messages: [
        {
          v: 1,
          op: 'message',
          id: 'msg_0001',
          seq: 1,
          role: MessageRole.USER,
          step: 'plan',
          lifecycle: 'completed',
          content: [{ type: 'text', text: 'Desenhe a estrategia de cache.' }],
          created_at: '2026-11-25T10:30:01.000Z',
        },
        {
          v: 1,
          op: 'message',
          id: 'msg_0002',
          seq: 2,
          role: MessageRole.ASSISTANT,
          agent: 'architect',
          author: 'Architect',
          step: 'plan',
          lifecycle: 'completed',
          content: 'Usaremos cache-aside com invalidacao via pub/sub.',
          stream_parts: [
            { type: 'reasoning', text: 'Avaliando write-through vs cache-aside.' },
            {
              type: 'tool-call',
              toolCallId: 'tc_1',
              toolName: 'read_file',
              input: { path: 'src/catalog/cache.ts' },
            },
            {
              type: 'tool-result',
              toolCallId: 'tc_1',
              toolName: 'read_file',
              output: 'export const TTL_MS = 300_000;',
            },
            { type: 'text', text: 'Usaremos cache-aside com invalidacao via pub/sub.' },
          ],
          created_at: '2026-11-25T10:30:05.000Z',
        },
        {
          v: 1,
          op: 'message',
          id: 'msg_0003',
          seq: 3,
          role: MessageRole.ASSISTANT,
          agent: 'reviewer',
          author: 'Reviewer',
          step: 'review',
          lifecycle: 'completed',
          content: 'Revisao concluida sem bloqueios.',
          created_at: '2026-11-25T10:31:00.000Z',
        },
      ],
      compactions: [],
      comments: [
        {
          v: 1,
          id: 'cmt_0001',
          step: 'review',
          attempt: 1,
          author_type: 'agent',
          author_name: 'Reviewer',
          body: 'Verifiquei latencia p99 < 15ms e cobertura de testes.',
          evidence: [{ type: 'metric', value: '11ms' }],
          created_at: '2026-11-25T10:32:00.000Z',
        },
        {
          v: 1,
          id: 'cmt_0002',
          step: null,
          attempt: null,
          author_type: 'user',
          author_name: 'Caleul',
          body: 'Aprovado para producao.',
          created_at: '2026-11-25T10:35:00.000Z',
        },
      ],
    };

    const markdown = serializeTaskMarkdown(doc);

    // Must use Zed-style chronological flow (NO # Steps / ## Step: wrappers)
    expect(markdown).toContain('schema: 3');
    expect(markdown).not.toContain('# Steps');
    expect(markdown).not.toContain('## Step:');
    expect(markdown).toContain('## User');
    expect(markdown).toContain('## Assistant (`architect`)');
    expect(markdown).toContain('## Assistant (`reviewer`)');
    expect(markdown).toContain('<thinking>');
    expect(markdown).toContain('**Tool Call: read_file**');
    expect(markdown).toContain('Status: Completed');
    expect(markdown).toContain('## Output');
    expect(markdown).toContain('## Final Report');
    expect(markdown).toContain('## Comments');
    expect(markdown).toContain('### Reviewer (step: `review`)');
    expect(markdown).toContain('### Caleul');

    const parsed = parseTaskMarkdown(markdown);
    expect(parsed.frontmatter.schema).toBe(3);
    expect(parsed.frontmatter.title).toBe('Implementar cache distribuido');
    expect(parsed.frontmatter.step_executions).toHaveLength(1);
    expect(parsed.input).toBe(doc.input);
    expect(parsed.output).toBe(doc.output);
    expect(parsed.finalReport).toBe(doc.finalReport);
    expect(parsed.messages).toHaveLength(3);
    const msg2 = parsed.messages?.[1];
    expect(msg2?.op).toBe('message');
    if (msg2?.op === 'message') {
      expect(msg2.agent).toBe('architect');
      expect(msg2.step).toBe('plan');
      expect(msg2.stream_parts).toHaveLength(4);
    }
    expect(parsed.comments).toHaveLength(2);
    expect(parsed.comments?.[0]?.author_name).toBe('Reviewer');
    expect(parsed.comments?.[0]?.step).toBe('review');
    expect(parsed.comments?.[0]?.evidence).toEqual([{ type: 'metric', value: '11ms' }]);
    expect(parsed.comments?.[1]?.author_type).toBe('user');
    expect(parsed.comments?.[1]?.body).toBe('Aprovado para producao.');
  });

  it('does not let ## Output, ## Final Report, or ## Comments inside assistant prose corrupt v3 section splitting', () => {
    const doc: DotAgentsTaskDocument = {
      frontmatter: {
        schema: TASK_MARKDOWN_SCHEMA_VERSION,
        title: 'Documentar formato',
        type: TaskType.RAW,
        status: TaskStatus.COMPLETED,
        completed_steps: [],
        step_executions: [],
        attachments: [],
        compactions: [],
        created_at: now,
        updated_at: now,
      },
      input: 'Escreva um template de relatorio.',
      output: 'Saida real da task.',
      finalReport: 'Relatorio final real.',
      messages: [
        {
          v: 1,
          op: 'message',
          id: 'msg_0001',
          seq: 1,
          role: MessageRole.ASSISTANT,
          agent: 'writer',
          lifecycle: 'completed',
          content: 'Use a estrutura abaixo:\n\n## Output\n\nExemplo de output no texto.\n\n## Comments\n\nExemplo de comentario no texto.',
          created_at: now,
        },
      ],
      compactions: [],
      comments: [
        {
          v: 1,
          id: 'cmt_0001',
          author_type: 'user',
          author_name: 'Human',
          body: 'Comentario real da task.',
          created_at: now,
        },
      ],
    };

    const markdown = serializeTaskMarkdown(doc);
    const parsed = parseTaskMarkdown(markdown);

    expect(parsed.messages).toHaveLength(1);
    const first = parsed.messages?.[0];
    expect(first?.op).toBe('message');
    if (first?.op === 'message') {
      expect(first.content).toContain('Exemplo de output no texto.');
      expect(first.content).toContain('Exemplo de comentario no texto.');
    }
    expect(parsed.output).toBe('Saida real da task.');
    expect(parsed.finalReport).toBe('Relatorio final real.');
    expect(parsed.comments).toHaveLength(1);
    expect(parsed.comments?.[0]?.body).toBe('Comentario real da task.');
  });

  it('automatically parses a pure Zed/Markdown task file without YAML frontmatter or HTML comments', () => {
    const pureMarkdown = [
      '# Corrigir autenticacao OAuth',
      '',
      'Corrigir refresh token expirando antes do prazo.',
      '',
      '## User',
      '',
      'Investigue por que o refresh token falha apos 15 minutos.',
      '',
      '## Assistant (`backend`)',
      '',
      '<thinking>',
      'Verificando clock skew na validacao JWT.',
      '</thinking>',
      '',
      '**Tool Call: `grep`**',
      'Status: Completed',
      '',
      'Input:',
      '```json',
      '{"pattern":"refreshToken"}',
      '```',
      '',
      'Output:',
      '```',
      'src/auth/token.ts:42',
      '```',
      '',
      '## Assistant',
      '',
      'Corrigi o calculo de expiracao para usar segundos em vez de milissegundos.',
      '',
      '## Output',
      '',
      'PR pronta com testes unitarios.',
      '',
      '## Comments',
      '',
      '### Reviewer (step: `qa`) — 2026-11-25 11:00',
      '',
      'Validado em staging.',
      '',
      '### Human — 2026-11-25 11:15',
      '',
      'Pode fazer merge.',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(pureMarkdown, {
      fallbackTitle: 'corrigir-oauth',
      fallbackTimestamp: now,
      defaultType: TaskType.AGENCY,
    });

    expect(parsed.frontmatter.title).toBe('Corrigir autenticacao OAuth');
    expect(parsed.frontmatter.type).toBe(TaskType.AGENCY);
    expect(parsed.frontmatter.status).toBe(TaskStatus.COMPLETED);
    expect(parsed.input).toBe('Corrigir refresh token expirando antes do prazo.');
    expect(parsed.output).toBe('PR pronta com testes unitarios.');
    expect(parsed.messages).toHaveLength(2);

    const assistantMsg = parsed.messages?.[1];
    expect(assistantMsg?.op).toBe('message');
    if (assistantMsg?.op === 'message') {
      expect(assistantMsg.role).toBe(MessageRole.ASSISTANT);
      expect(assistantMsg.agent).toBe('backend');
      expect(assistantMsg.content).toBe('Corrigi o calculo de expiracao para usar segundos em vez de milissegundos.');
      expect(assistantMsg.stream_parts?.some((p) => p.type === 'reasoning' || p.type === 'reasoning-delta')).toBe(true);
      expect(assistantMsg.stream_parts?.some((p) => p.type === 'tool-call' && p.toolName === 'grep')).toBe(true);
    }

    expect(parsed.comments).toHaveLength(2);
    expect(parsed.comments?.[0]?.author_name).toBe('Reviewer');
    expect(parsed.comments?.[0]?.author_type).toBe('agent');
    expect(parsed.comments?.[0]?.step).toBe('qa');
    expect(parsed.comments?.[0]?.body).toBe('Validado em staging.');
    expect(parsed.comments?.[1]?.author_name).toBe('Human');
    expect(parsed.comments?.[1]?.author_type).toBe('user');
    expect(parsed.comments?.[1]?.body).toBe('Pode fazer merge.');
  });

  it('preserves backward compatibility with legacy v2 task Markdown (# Input, # Steps, # Output, # Final Report)', () => {
    const legacyV2 = [
      '---',
      'schema: 2',
      'title: Legacy Task',
      'type: agency',
      'status: completed',
      'created_at: 2026-11-20T09:00:00.000Z',
      'updated_at: 2026-11-20T09:30:00.000Z',
      '---',
      '',
      '# Input',
      '',
      'Executar migracao legada.',
      '',
      '# Steps',
      '',
      '## Step: `build`',
      '',
      '<!-- dotagents:msg {"v":1,"op":"message","id":"msg_0001","seq":1,"role":"assistant","agent":"builder","step":"build","created_at":"2026-11-20T09:10:00.000Z"} -->',
      '### Assistant (`builder`) — 2026-11-20 09:10',
      '',
      'Build verde.',
      '',
      '# Output',
      '',
      'Migracao concluida.',
      '',
      '# Final Report',
      '',
      'Zero erros.',
      '',
    ].join('\n');

    const parsed = parseTaskMarkdown(legacyV2);
    expect(parsed.frontmatter.title).toBe('Legacy Task');
    expect(parsed.input).toBe('Executar migracao legada.');
    expect(parsed.output).toBe('Migracao concluida.');
    expect(parsed.finalReport).toBe('Zero erros.');
    expect(parsed.messages).toHaveLength(1);
    const first = parsed.messages?.[0];
    if (first?.op === 'message') {
      expect(first.agent).toBe('builder');
      expect(first.step).toBe('build');
      expect(first.content).toBe('Build verde.');
    }
  });

  it('formats a clean Zed-style Markdown view via formatTaskAsZedMarkdown that re-imports cleanly', () => {
    const doc: DotAgentsTaskDocument = {
      frontmatter: {
        schema: TASK_MARKDOWN_SCHEMA_VERSION,
        title: 'Export Clean Task',
        type: TaskType.RAW,
        status: TaskStatus.COMPLETED,
        completed_steps: [],
        step_executions: [],
        attachments: [],
        compactions: [],
        created_at: now,
        updated_at: now,
      },
      input: 'Fazer auditoria de dependencias.',
      output: 'Nenhuma vulnerabilidade critica.',
      finalReport: 'Tudo certo.',
      messages: [
        {
          v: 1,
          op: 'message',
          id: 'msg_0001',
          seq: 1,
          role: MessageRole.ASSISTANT,
          agent: 'auditor',
          lifecycle: 'completed',
          content: 'Auditei 42 pacotes.',
          created_at: now,
        },
      ],
      compactions: [],
      comments: [
        {
          v: 1,
          id: 'cmt_0001',
          author_type: 'user',
          author_name: 'Human',
          body: 'Excelente!',
          created_at: now,
        },
      ],
    };

    const clean = formatTaskAsZedMarkdown(doc);
    expect(clean).not.toContain('<!-- dotagents:');
    expect(clean).not.toContain('---');

    const reimported = parseTaskMarkdown(clean, { fallbackTimestamp: now });
    expect(reimported.frontmatter.title).toBe('Export Clean Task');
    expect(reimported.input).toBe('Fazer auditoria de dependencias.');
    expect(reimported.output).toBe('Nenhuma vulnerabilidade critica.');
    expect(reimported.finalReport).toBe('Tudo certo.');
    expect(reimported.messages).toHaveLength(1);
    expect(reimported.comments).toHaveLength(1);
    expect(reimported.comments?.[0]?.body).toBe('Excelente!');
  });
});
