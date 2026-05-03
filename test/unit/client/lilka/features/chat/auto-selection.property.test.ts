import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 5: Auto-selection of first entity when none selected
 *
 * **Validates: Requirements 4.3**
 *
 * For any non-empty list of agents, if no agent is currently selected
 * (`activeAgentId === null`), the system should auto-select the first
 * agent in the list.
 *
 * This test validates the pure auto-selection logic extracted from the
 * `useEffect` in ChatPage that handles agent auto-selection.
 */

// ---------------------------------------------------------------------------
// Pure function extracted from ChatPage useEffect (Req 4.3)
// ---------------------------------------------------------------------------

/**
 * Mirrors the auto-selection logic from ChatPage:
 *
 * ```ts
 * useEffect(() => {
 *   if (!activeAgentId && agentsQuery.data && agentsQuery.data.length > 0) {
 *     setActiveAgentId(agentsQuery.data[0]?.id ?? null);
 *   }
 * }, [agentsQuery.data, activeAgentId]);
 * ```
 */
function autoSelectAgent(activeAgentId: string | null, agents: { id: string }[]): string | null {
  if (!activeAgentId && agents.length > 0) {
    return agents[0]?.id ?? null;
  }
  return activeAgentId;
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a single agent object with a UUID id. */
const agentArb: fc.Arbitrary<{ id: string }> = fc.record({ id: fc.uuid() });

/** Generates a non-empty array of agents (1–20 items). */
const nonEmptyAgentsArb: fc.Arbitrary<{ id: string }[]> = fc.array(agentArb, {
  minLength: 1,
  maxLength: 20,
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 5: Auto-selection of first entity when none selected', () => {
  it('selects the first agent when activeAgentId is null and agents list is non-empty', () => {
    fc.assert(
      fc.property(nonEmptyAgentsArb, (agents) => {
        const result = autoSelectAgent(null, agents);

        // The first agent in the list should be auto-selected
        expect(result).toBe(agents[0]?.id);
      }),
      { numRuns: 100 },
    );
  });

  it('does not change activeAgentId when one is already set', () => {
    fc.assert(
      fc.property(fc.uuid(), nonEmptyAgentsArb, (existingAgentId, agents) => {
        const result = autoSelectAgent(existingAgentId, agents);

        // The existing selection should be preserved, not overwritten
        expect(result).toBe(existingAgentId);
      }),
      { numRuns: 100 },
    );
  });

  it('returns null when agents list is empty and no agent is selected', () => {
    fc.assert(
      fc.property(fc.constant(null), fc.constant([] as { id: string }[]), (activeAgentId, agents) => {
        const result = autoSelectAgent(activeAgentId, agents);

        // No agents to select from, should remain null
        expect(result).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('preserves existing selection even when agents list is empty', () => {
    fc.assert(
      fc.property(fc.uuid(), (existingAgentId) => {
        const result = autoSelectAgent(existingAgentId, []);

        // Existing selection is preserved regardless of empty list
        expect(result).toBe(existingAgentId);
      }),
      { numRuns: 100 },
    );
  });

  it('always selects the first agent, regardless of list size', () => {
    fc.assert(
      fc.property(nonEmptyAgentsArb, (agents) => {
        const result = autoSelectAgent(null, agents);

        // Must always be the first element, never any other
        expect(result).toBe(agents[0]?.id);
        // And it must not be null since the list is non-empty
        expect(result).not.toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
