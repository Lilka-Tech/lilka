import { describe, expect, it } from 'bun:test';
import {
  CHAT_MARKDOWN_SCHEMA_VERSION,
  type DotAgentsChatDocument,
  formatCompactionAsZedMarkdown,
  formatMessageAsZedMarkdown,
  parseChatMarkdown,
  parseZedThreadMarkdown,
  serializeChatMarkdown,
} from '@/server/shared/dotagents';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

describe('Zed Thread Markdown Codec & DotAgents Chat v3 compatibility', () => {
  it('parses a pure Zed-exported Markdown thread (user, assistant, thinking, tool calls, diff, terminal, compaction, elicitation, session message)', () => {
    const zedMarkdown = [
      '# Refactor Auth Service',
      '',
      '## User',
      '',
      'Please inspect `src/auth.ts` and fix the token expiry bug.',
      '',
      '## Assistant',
      '',
      '<thinking>',
      'Let me read the auth module first and check the unit tests.',
      '</thinking>',
      '',
      'I will inspect the authentication file and run the test suite.',
      '',
      '**Tool Call: Read `src/auth.ts`**',
      'Status: Completed',
      '',
      'Diff: src/auth.ts',
      '```',
      '-const TTL = 0;',
      '+const TTL = 3600;',
      '```',
      '',
      '**Tool Call: Run `bun test`**',
      'Status: Failed',
      '',
      'Terminal:',
      '```',
      'FAIL test/auth.test.ts',
      'Expected 3600, received 0',
      '```',
      '',
      'Found the bug and updated the TTL.',
      '',
      '## Context Compaction (Completed)',
      '',
      'Compacted earlier exploration turns: updated TTL in src/auth.ts to 3600s.',
      '',
      '## Input Requested',
      '',
      'Should I also rotate existing refresh tokens?',
      '',
      '## Message from `reviewer` to `architect`',
      '',
      'Looks good to me.',
      '',
    ].join('\n');

    const parsed = parseZedThreadMarkdown(zedMarkdown);
    expect(parsed.title).toBe('Refactor Auth Service');
    expect(parsed.compactions).toHaveLength(1);
    expect(parsed.compactions[0]?.summary).toContain('updated TTL in src/auth.ts to 3600s');

    expect(parsed.messages).toHaveLength(4);
    expect(parsed.messages[0]?.role).toBe(MessageRole.USER);
    expect(parsed.messages[0]?.content).toBe('Please inspect `src/auth.ts` and fix the token expiry bug.');

    const assistant = parsed.messages[1];
    expect(assistant?.role).toBe(MessageRole.ASSISTANT);
    expect(assistant?.content).toContain('I will inspect the authentication file');
    expect(assistant?.content).toContain('Found the bug and updated the TTL.');

    const streamParts = assistant?.streamParts ?? [];
    const reasoningParts = streamParts.filter((part) => part.type === 'reasoning-delta');
    const toolCalls = streamParts.filter((part) => part.type === 'tool-call');
    const toolResults = streamParts.filter((part) => part.type === 'tool-result');
    const toolErrors = streamParts.filter((part) => part.type === 'tool-error');

    expect(reasoningParts).toHaveLength(1);
    expect(reasoningParts[0]?.text).toContain('Let me read the auth module first');
    expect(toolCalls).toHaveLength(2);
    expect(toolCalls[0]?.toolName).toBe('Read `src/auth.ts`');
    expect(toolCalls[1]?.toolName).toBe('Run `bun test`');
    expect(toolResults).toHaveLength(1);
    expect(String(toolResults[0]?.output)).toContain('Diff: src/auth.ts');
    expect(toolErrors).toHaveLength(1);
    expect(String(toolErrors[0]?.error)).toContain('FAIL test/auth.test.ts');

    expect(parsed.messages[2]?.role).toBe(MessageRole.ASSISTANT);
    expect(parsed.messages[2]?.author).toBe('Input Requested');
    expect(String(parsed.messages[2]?.content)).toContain('Should I also rotate existing refresh tokens?');
    expect(parsed.messages[3]?.role).toBe(MessageRole.ASSISTANT);
    expect(parsed.messages[3]?.author).toContain('reviewer');
    expect(String(parsed.messages[3]?.content)).toContain('Looks good to me.');
  });

  it('ignores Zed headings, tool markers, thinking tags, and dotagents markers inside fenced code blocks', () => {
    const markdown = [
      '# Code Fence Safety',
      '',
      '## User',
      '',
      'Here is a sample markdown snippet:',
      '',
      '````markdown',
      '## User',
      '',
      'Fake user heading inside code fence',
      '',
      '## Assistant',
      '',
      '<thinking>',
      'Not real thinking',
      '</thinking>',
      '',
      '**Tool Call: Fake Tool**',
      'Status: Completed',
      '',
      '<!-- dotagents:msg {"v":1,"op":"message","id":"fake"} -->',
      '````',
      '',
      'Still the same user turn.',
      '',
      '## Assistant',
      '',
      'Understood, those fenced headings stayed intact.',
      '',
    ].join('\n');

    const parsed = parseZedThreadMarkdown(markdown);
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]?.role).toBe(MessageRole.USER);
    expect(String(parsed.messages[0]?.content)).toContain('Fake user heading inside code fence');
    expect(String(parsed.messages[0]?.content)).toContain('Still the same user turn.');
    expect(parsed.messages[1]?.role).toBe(MessageRole.ASSISTANT);
    expect(parsed.messages[1]?.streamParts).toBeUndefined();
  });

  it('safely fences tool outputs that contain un-fenced Zed headings so round-trip never splits messages', () => {
    const now = '2026-11-25T10:00:00.000Z';
    const exported = formatMessageAsZedMarkdown({
      role: MessageRole.ASSISTANT,
      content: 'Read complete.',
      streamParts: [
        { type: 'tool-call', toolCallId: 'tc_1', toolName: 'read_file', input: { path: 'chat.md' } },
        {
          type: 'tool-result',
          toolCallId: 'tc_1',
          toolName: 'read_file',
          output: '## User\n\nNested markdown inside tool output!\n\n## Assistant\n\nAlso nested.',
        },
        { type: 'text-delta', text: 'Read complete.' },
      ],
    });

    expect(exported).toContain('**Tool Call: read_file**');
    expect(exported).toContain('Status: Completed');
    expect(exported).toContain('```');

    const reparsed = parseChatMarkdown(`# Round Trip Safety\n\n## User\n\nRead chat.md\n\n${exported}`, {
      fallbackTimestamp: now,
    });
    expect(reparsed.messages).toHaveLength(2);
    expect(reparsed.messages[0]?.op === 'message' && reparsed.messages[0].role).toBe(MessageRole.USER);
    const assistantEvt = reparsed.messages[1];
    expect(assistantEvt?.op).toBe('message');
    if (assistantEvt?.op === 'message') {
      expect(assistantEvt.role).toBe(MessageRole.ASSISTANT);
      const toolResult = assistantEvt.stream_parts?.find((part) => part.type === 'tool-result');
      expect(String(toolResult?.output)).toContain('Nested markdown inside tool output!');
    }
  });

  it('serializes DotAgents chat v3 in Zed-visible Markdown without duplicating plain text inside HTML comments', () => {
    const now = '2026-11-25T10:00:00.000Z';
    const doc: DotAgentsChatDocument = {
      frontmatter: {
        schema: CHAT_MARKDOWN_SCHEMA_VERSION,
        title: 'Zed Format Storage',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        pinned: false,
        archived: false,
        parent_history_access: true,
        transitions: [],
        compactions: [
          {
            v: 1,
            id: 'cmp_1',
            created_at: now,
            summary: 'Summarized first 20 messages.',
            compacted_message_count: 20,
          },
        ],
        created_at: now,
        updated_at: now,
      },
      sessionContext: '',
      messages: [
        {
          v: 1,
          op: 'message',
          id: 'm1',
          seq: 1,
          role: MessageRole.USER,
          created_at: now,
          content: [{ type: 'text', text: 'Explain hexagonal architecture briefly.' }],
        },
        {
          v: 1,
          op: 'message',
          id: 'm2',
          seq: 2,
          role: MessageRole.ASSISTANT,
          author: 'Architect',
          created_at: now,
          content: 'Hexagonal architecture isolates domain logic behind ports and adapters.',
          stream_parts: [
            { type: 'reasoning-delta', text: 'Keep it concise and practical.' },
            { type: 'tool-call', toolCallId: 'tc_1', toolName: 'search_docs', input: { q: 'ports' } },
            { type: 'tool-result', toolCallId: 'tc_1', toolName: 'search_docs', output: 'Found 3 references' },
            { type: 'text-delta', text: 'Hexagonal architecture isolates domain logic behind ports and adapters.' },
          ],
          usage: { inputTokens: 12, outputTokens: 25, totalTokens: 37 },
        },
      ],
      compactions: [
        {
          v: 1,
          id: 'cmp_1',
          created_at: now,
          summary: 'Summarized first 20 messages.',
          compacted_message_count: 20,
        },
      ],
    };

    const markdown = serializeChatMarkdown(doc);
    expect(markdown).toContain(`schema: ${CHAT_MARKDOWN_SCHEMA_VERSION}`);
    expect(markdown).toContain('## User\n\nExplain hexagonal architecture briefly.');
    expect(markdown).toContain('## Assistant\n\n<thinking>\nKeep it concise and practical.\n</thinking>');
    expect(markdown).toContain('**Tool Call: search_docs**\nStatus: Completed\n\nInput:\n```json\n{\n  "q": "ports"\n}\n```\n\nOutput:\nFound 3 references');
    expect(markdown).toContain('<!-- dotagents:msg ');
    // Plain user text is NOT duplicated in the HTML metadata comment
    const firstCommentLine = markdown.split('\n').find((line) => line.startsWith('<!-- dotagents:msg ')) ?? '';
    expect(firstCommentLine).toContain('"_body_text_part":true');
    expect(firstCommentLine).not.toContain('Explain hexagonal architecture briefly.');

    const reparsed = parseChatMarkdown(markdown);
    expect(reparsed.frontmatter.schema).toBe(CHAT_MARKDOWN_SCHEMA_VERSION);
    expect(reparsed.frontmatter.title).toBe('Zed Format Storage');
    expect(reparsed.messages).toHaveLength(2);
    expect(reparsed.messages[0]?.op === 'message' && reparsed.messages[0].content).toEqual([{ type: 'text', text: 'Explain hexagonal architecture briefly.' }]);
    const reparsedAssistant = reparsed.messages[1];
    expect(reparsedAssistant?.op).toBe('message');
    if (reparsedAssistant?.op === 'message') {
      expect(reparsedAssistant.content).toBe('Hexagonal architecture isolates domain logic behind ports and adapters.');
      expect(reparsedAssistant.usage?.totalTokens).toBe(37);
      expect(reparsedAssistant.stream_parts).toHaveLength(4);
    }
    expect(reparsed.compactions).toHaveLength(1);
    expect(formatCompactionAsZedMarkdown({ summary: 'Test summary' })).toContain('## Context Compaction (Completed)');
  });

  it('remains backward-compatible with legacy Lilka v2 chat Markdown and rejects arbitrary invalid Markdown', () => {
    const legacyV2 = [
      '---',
      'schema: 2',
      'title: Legacy Chat',
      'kind: agent',
      'surface: chat',
      'created_at: 2026-10-01T00:00:00.000Z',
      'updated_at: 2026-10-01T00:05:00.000Z',
      '---',
      '',
      '## User — 2026-10-01T00:00:00.000Z',
      '<!-- dotagents:msg {"v":1,"op":"message","id":"m1","seq":1,"role":"user","created_at":"2026-10-01T00:00:00.000Z","_body_string":true} -->',
      '',
      'Hello from v2',
      '',
      '## Assistant (Architect) — 2026-10-01T00:01:00.000Z',
      '<!-- dotagents:msg {"v":1,"op":"message","id":"m2","seq":2,"role":"assistant","author":"Architect","created_at":"2026-10-01T00:01:00.000Z","_body_string":true} -->',
      '',
      'Hi there!',
      '',
    ].join('\n');

    const parsed = parseChatMarkdown(legacyV2);
    expect(parsed.frontmatter.title).toBe('Legacy Chat');
    expect(parsed.messages).toHaveLength(2);
    expect(parsed.messages[0]?.op === 'message' && parsed.messages[0].content).toBe('Hello from v2');
    expect(parsed.messages[1]?.op === 'message' && parsed.messages[1].content).toBe('Hi there!');

    expect(() => parseChatMarkdown('# Random README\n\nNo Zed turns and no frontmatter here.')).toThrow();
  });
});
