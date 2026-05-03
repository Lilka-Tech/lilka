import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 14: Busca de conversas é case-insensitive e abrange todos os kinds
 *
 * **Validates: Requirements 9.3**
 *
 * For any set of conversations (agent and agency) and any search substring
 * in any combination of upper/lower case, the search must return all
 * conversations whose title contains the substring, regardless of `kind`.
 */

/** Minimal conversation shape used by the ChatSidebar filter. */
interface Conversation {
  id: string;
  title: string;
  kind: 'agent' | 'agency';
}

/**
 * Pure filtering logic extracted from ChatSidebar.
 * Replicates: `conversations.filter((c) => c.title.toLowerCase().includes(q))`
 * where `q = query.trim().toLowerCase()`.
 */
function filterConversationsByTitle(conversations: Conversation[], query: string): Conversation[] {
  const q = query.trim().toLowerCase();
  if (!q) return conversations;
  return conversations.filter((c) => c.title.toLowerCase().includes(q));
}

/**
 * Arbitrary that generates a non-empty conversation title (1-80 chars)
 * using printable ASCII characters to ensure meaningful search strings.
 */
const titleArb = fc.string({ minLength: 1, maxLength: 80 }).filter((s) => s.trim().length > 0);

/** Arbitrary for conversation kind. */
const kindArb = fc.constantFrom<'agent' | 'agency'>('agent', 'agency');

/** Arbitrary that generates a single conversation. */
const conversationArb: fc.Arbitrary<Conversation> = fc.record({
  id: fc.uuid(),
  title: titleArb,
  kind: kindArb,
});

/** Arbitrary that generates a list of conversations (0-20 items). */
const conversationListArb = fc.array(conversationArb, { minLength: 0, maxLength: 20 });

/**
 * Arbitrary that takes a string and returns a random non-empty substring of it.
 */
function substringOf(source: string): fc.Arbitrary<string> {
  if (source.length === 0) return fc.constant('');
  return fc
    .tuple(fc.integer({ min: 0, max: source.length - 1 }), fc.integer({ min: 1, max: source.length }))
    .filter(([start, end]) => start < end)
    .map(([start, end]) => source.slice(start, end));
}

/**
 * Arbitrary that randomly changes the case of each character in a string.
 * This produces variations like "Hello" → "hELlO", "HELLO", "hello", etc.
 */
function randomCase(source: string): fc.Arbitrary<string> {
  return fc.array(fc.boolean(), { minLength: source.length, maxLength: source.length }).map((flags) =>
    source
      .split('')
      .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
      .join(''),
  );
}

describe('Property 14: Busca de conversas é case-insensitive e abrange todos os kinds', () => {
  it('searching with any case variation of a title substring always includes the conversation, regardless of kind', () => {
    fc.assert(
      fc.property(
        kindArb.chain((kind) =>
          titleArb.chain((title) =>
            substringOf(title).chain((sub) =>
              randomCase(sub).map((casedSub) => ({
                kind,
                title,
                query: casedSub,
              })),
            ),
          ),
        ),
        ({ kind, title, query }) => {
          const conversations: Conversation[] = [{ id: 'test-id', title, kind }];
          const results = filterConversationsByTitle(conversations, query);

          // The conversation must always be found regardless of query case and kind
          expect(results).toHaveLength(1);
          expect(results[0].id).toBe('test-id');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('search results include both agent and agency conversations that match', () => {
    fc.assert(
      fc.property(
        titleArb.chain((sharedTitle) =>
          substringOf(sharedTitle).chain((sub) =>
            randomCase(sub).map((casedSub) => ({
              sharedTitle,
              query: casedSub,
            })),
          ),
        ),
        ({ sharedTitle, query }) => {
          const conversations: Conversation[] = [
            { id: 'agent-conv', title: sharedTitle, kind: 'agent' },
            { id: 'agency-conv', title: sharedTitle, kind: 'agency' },
          ];
          const results = filterConversationsByTitle(conversations, query);

          // Both agent and agency conversations with matching titles must be returned
          expect(results).toHaveLength(2);
          const resultIds = new Set(results.map((r) => r.id));
          expect(resultIds.has('agent-conv')).toBe(true);
          expect(resultIds.has('agency-conv')).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('non-matching query excludes conversations regardless of kind', () => {
    fc.assert(
      fc.property(
        conversationListArb,
        fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
        (conversations, query) => {
          const results = filterConversationsByTitle(conversations, query);
          const q = query.trim().toLowerCase();

          for (const conv of conversations) {
            const matches = conv.title.toLowerCase().includes(q);
            const inResults = results.some((r) => r.id === conv.id);

            // A conversation is in results if and only if its title matches
            expect(inResults).toBe(matches);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('empty or whitespace-only query returns all conversations of all kinds', () => {
    fc.assert(
      fc.property(conversationListArb, fc.constantFrom('', ' ', '  ', '   '), (conversations, whitespaceQuery) => {
        const results = filterConversationsByTitle(conversations, whitespaceQuery);
        expect(results).toHaveLength(conversations.length);
      }),
      { numRuns: 100 },
    );
  });

  it('filter does not discriminate by kind — same title yields same match result for agent and agency', () => {
    fc.assert(
      fc.property(
        titleArb,
        fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
        (title, query) => {
          const agentConv: Conversation = { id: 'agent-id', title, kind: 'agent' };
          const agencyConv: Conversation = { id: 'agency-id', title, kind: 'agency' };

          const agentResults = filterConversationsByTitle([agentConv], query);
          const agencyResults = filterConversationsByTitle([agencyConv], query);

          // Both should have the same match outcome since kind is irrelevant
          expect(agentResults.length).toBe(agencyResults.length);
        },
      ),
      { numRuns: 100 },
    );
  });
});
