import { describe, expect, it } from 'bun:test';
import {
  parsePortableConversationMarkdown,
  parsePortableTaskMarkdown,
  serializePortableConversationMarkdown,
  serializePortableTaskMarkdown,
} from '@/server/lilka/harness/history/portable-zed-history.codec';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

describe('portable Zed Markdown history codec (conversations & agency tasks)', () => {
  it('serializes and parses a conversation as pure Zed Markdown with minimal YAML frontmatter and zero HTML/JSON markers', () => {
    const markdown = serializePortableConversationMarkdown({
      metadata: {
        id: '11111111-1111-4111-8111-111111111101',
        title: 'Refactor Auth Flow',
        surface: 'chat',
        archived: false,
        parentConversationId: null,
        createdAt: '2026-12-12T19:48:16.000Z',
        updatedAt: '2026-12-12T21:38:16.000Z',
      },
      messages: [
        {
          role: MessageRole.USER,
          content: [{ type: 'text', text: 'Inspect src/auth.ts and fix the TTL bug.' }],
        },
        {
          role: MessageRole.ASSISTANT,
          content: 'Updated TTL to 3600s.',
          streamParts: [
            { type: 'reasoning', text: 'Checking TTL default in src/auth.ts.' },
            { type: 'tool-call', toolCallId: 'tc-1', toolName: 'read_file', input: { path: 'src/auth.ts' } },
            { type: 'tool-result', toolCallId: 'tc-1', toolName: 'read_file', output: { diff: '-const TTL = 0;\n+const TTL = 3600;', path: 'src/auth.ts' } },
            { type: 'text', text: 'Updated TTL to 3600s.' },
          ],
        },
      ],
    });

    expect(markdown).not.toContain('<!-- dotagents:');
    expect(markdown).toContain('# Refactor Auth Flow');
    expect(markdown).toContain('## User');
    expect(markdown).toContain('## Assistant');
    expect(markdown).toContain('<thinking>');
    expect(markdown).toContain('**Tool Call: read_file**');
    expect(markdown).toContain('Status: Completed');
    expect(markdown).toContain('Diff: src/auth.ts');

    const parsed = parsePortableConversationMarkdown(markdown);
    expect(parsed.metadata.id).toBe('11111111-1111-4111-8111-111111111101');
    expect(parsed.metadata.title).toBe('Refactor Auth Flow');
    expect(parsed.metadata.settled).toBe(false);
    expect(markdown).not.toContain('settled:');
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]?.role).toBe(MessageRole.USER);
    expect(parsed.messages[0]?.content).toBe('Inspect src/auth.ts and fix the TTL bug.');
    expect(parsed.messages[1]?.role).toBe(MessageRole.ASSISTANT);
    expect(parsed.messages[1]?.content).toContain('Updated TTL to 3600s.');
    expect(parsed.messages[1]?.streamParts?.some((part) => part.type === 'tool-call' && part.toolName === 'read_file')).toBe(true);
  });

  it('round-trips settled: true in portable conversation frontmatter', () => {
    const markdown = serializePortableConversationMarkdown({
      metadata: {
        id: '11111111-1111-4111-8111-111111111109',
        title: 'Settled Chat',
        surface: 'chat',
        archived: false,
        settled: true,
        parentConversationId: null,
        createdAt: '2026-12-12T19:48:16.000Z',
        updatedAt: '2026-12-12T21:38:16.000Z',
      },
      messages: [],
    });

    expect(markdown).toContain('settled: true');
    const parsed = parsePortableConversationMarkdown(markdown);
    expect(parsed.metadata.settled).toBe(true);
  });

  it('serializes and parses an agency task as pure Zed Markdown with turns, output, and comments', () => {
    const markdown = serializePortableTaskMarkdown({
      metadata: {
        id: '55555555-5555-4555-8555-555555555502',
        status: 'completed',
        startedAt: '2026-12-12T21:00:00.000Z',
        finishedAt: '2026-12-12T21:30:00.000Z',
        parentTaskId: null,
      },
      title: 'Validate dotagents layout',
      request: 'Verify .agents layout contains zero JSON or lock files.',
      messages: [
        {
          role: MessageRole.ASSISTANT,
          agent: 'Architect',
          content: 'Checked all directories and verified clean Markdown.',
        },
      ],
      output: 'All checks passed cleanly.',
      comments: [
        {
          authorType: 'agent',
          authorName: 'QA Reviewer',
          stepRef: 'qa',
          body: 'Confirmed zero .ndjson and zero .lock files.',
          createdAt: '2026-12-12T21:25:00.000Z',
        },
      ],
    });

    expect(markdown).not.toContain('<!-- dotagents:');
    expect(markdown).toContain('# Validate dotagents layout');
    expect(markdown).toContain('## Assistant (`Architect`)');
    expect(markdown).toContain('## Output');
    expect(markdown).toContain('## Comments');
    expect(markdown).toContain('### QA Reviewer (step: `qa`) — 2026-12-12 21:25');

    const parsed = parsePortableTaskMarkdown(markdown);
    expect(parsed.metadata.id).toBe('55555555-5555-4555-8555-555555555502');
    expect(parsed.metadata.status).toBe('completed');
    expect(parsed.request).toBe('Verify .agents layout contains zero JSON or lock files.');
    expect(parsed.output).toBe('All checks passed cleanly.');
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.comments).toHaveLength(1);
    expect(parsed.comments[0]).toMatchObject({
      authorName: 'QA Reviewer',
      stepRef: 'qa',
      body: 'Confirmed zero .ndjson and zero .lock files.',
    });
  });
});
