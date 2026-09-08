// Scalable project-snapshot (schema v8) fixture generator.
//
// Builds a valid ProjectSnapshot by extending EMPTY_PROJECT_SNAPSHOT with N
// conversations (each with M messages) and K memory entries. The generated
// value validates against ProjectSnapshotSchema, so it can drive both the
// serialization (byte-length) and validation (parse) microbenchmarks against a
// realistic large snapshot — the schema caps collections at 10k items and 16MiB.
//
// A few fields intentionally embed secret-looking strings so the redaction
// microbench has something to scrub.

import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const ISO = '2026-09-05T12:00:00.000Z';
const role = (index: number) => (index % 2 === 0 ? MessageRole.USER : MessageRole.ASSISTANT);

function messageContent(index: number): string {
  // Mixed content incl. a fake secret to exercise redaction paths.
  const secretish = index % 7 === 0 ? ' token=sk-fixture-ABCDEFGHIJKLMNOPQR012345' : '';
  return `Message ${index}: discuss the architecture, decisions and next steps in detail.${secretish}`;
}

/**
 * @param {object} [options]
 * @param {number} [options.conversations]
 * @param {number} [options.messagesPerConversation]
 * @param {number} [options.memories]
 */
export function makeProjectSnapshot(options: { conversations?: number; messagesPerConversation?: number; memories?: number } = {}) {
  const conversations = options.conversations ?? 40;
  const messagesPerConversation = options.messagesPerConversation ?? 30;
  const memories = options.memories ?? 200;

  const conversationItems = Array.from({ length: conversations }, (_value, cIndex) => ({
    ref: `conversation:fixture-${cIndex}`,
    title: `Conversation ${cIndex} — feature work and review`,
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    targetRef: cIndex % 4 === 0 ? `agent:fixture-${cIndex}` : null,
    targetName: cIndex % 4 === 0 ? `Agent ${cIndex}` : null,
    pinned: cIndex % 10 === 0,
    updatedAt: ISO,
    messages: Array.from({ length: messagesPerConversation }, (_v, mIndex) => ({
      ref: `message:fixture-${cIndex}-${mIndex}`,
      role: role(mIndex),
      content: messageContent(mIndex),
      input: mIndex % 3 === 0 ? `input ${mIndex}` : null,
      output: mIndex % 3 === 1 ? `output ${mIndex}` : null,
      createdAt: ISO,
    })),
  }));

  const memoryEntries = Array.from({ length: memories }, (_value, index) => ({
    ref: `memory:fixture-${index}`,
    title: `Durable memory ${index}`,
    content: `The project uses convention ${index} for module boundaries and ownership. Authorization: Bearer fixturetoken${index}abcdef.`,
    tags: ['architecture', `topic-${index % 20}`],
    active: index % 5 !== 0,
    source: `conversation:fixture-${index % Math.max(1, conversations)}`,
    updatedAt: ISO,
  }));

  return {
    ...structuredClone(EMPTY_PROJECT_SNAPSHOT),
    conversations: { items: conversationItems },
    memories: {
      profile: { content: 'Principal profile: senior engineer focused on platform quality.', active: true, version: 1, source: null, updatedAt: ISO },
      entries: memoryEntries,
      scopeSetting: { enabled: true, maxContextEntries: 50, config: null },
    },
  };
}

/** Rough scale presets for the bench. */
export const SNAPSHOT_PRESETS = {
  small: { conversations: 10, messagesPerConversation: 10, memories: 50 },
  medium: { conversations: 40, messagesPerConversation: 30, memories: 200 },
  large: { conversations: 120, messagesPerConversation: 60, memories: 800 },
};
