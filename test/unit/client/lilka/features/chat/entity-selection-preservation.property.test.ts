import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 4: Entity selection preservation across view switches
 *
 * **Validates: Requirements 7.4, 7.5**
 *
 * For any selected entity (agency ID or agent ID), switching to a different
 * sidebar view and then returning to the entity's view should preserve the
 * original selection.
 *
 * - `activeAgencyId` is preserved when switching agencies → agents → agencies
 *   but cleared when switching to conversations or projects.
 * - `activeAgentId` is NEVER cleared by view switches — it persists across all views.
 *
 * This test validates the pure state transition logic extracted from
 * `handleSidebarViewChange` in ChatPage.
 */

// ---------------------------------------------------------------------------
// Types mirroring ChatPage state
// ---------------------------------------------------------------------------

type SidebarView = 'conversations' | 'projects' | 'agencies' | 'agents';

interface ChatState {
  activeConversationId: string | null;
  previousConversationId: string | null;
  activeAgencyId: string | null;
  activeAgentId: string | null;
  sidebarView: SidebarView;
}

// ---------------------------------------------------------------------------
// Pure state transition function mirroring handleSidebarViewChange
// ---------------------------------------------------------------------------

/**
 * Mirrors the state transition logic from `handleSidebarViewChange` in ChatPage,
 * extended with `activeAgentId` tracking.
 */
function handleViewChange(state: ChatState, nextView: SidebarView): ChatState {
  const next: ChatState = { ...state, sidebarView: nextView };

  if (nextView === 'conversations') {
    // Restore previous conversation when switching back (Req 7.2, 7.3)
    if (state.previousConversationId) {
      next.activeConversationId = state.previousConversationId;
    }
    next.activeAgencyId = null;
    next.previousConversationId = null;
    // activeAgentId is NOT cleared (Req 7.5)
  } else if (nextView === 'agencies') {
    // Save current conversation so we can restore it when switching back (Req 7.2)
    if (state.activeConversationId) {
      next.previousConversationId = state.activeConversationId;
    }
    // activeAgencyId is preserved (Req 7.4)
    // activeAgentId is NOT cleared (Req 7.5)
  } else if (nextView === 'agents') {
    // Save current conversation so we can restore it when switching back (Req 7.3)
    if (state.activeConversationId) {
      next.previousConversationId = state.activeConversationId;
    }
    // activeAgentId is preserved (Req 7.5)
    // activeAgencyId is preserved when going agencies → agents
  } else if (nextView === 'projects') {
    // Clear agency state when switching to projects
    next.activeAgencyId = null;
    next.previousConversationId = null;
    // activeAgentId is NOT cleared (Req 7.5)
  }

  return next;
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const agencyIdArb: fc.Arbitrary<string> = fc.uuid();
const agentIdArb: fc.Arbitrary<string> = fc.uuid();

const sidebarViewArb: fc.Arbitrary<SidebarView> = fc.oneof(
  fc.constant('conversations' as const),
  fc.constant('projects' as const),
  fc.constant('agencies' as const),
  fc.constant('agents' as const),
);

/** Views that do NOT clear activeAgencyId (agencies and agents). */
const agencyPreservingViewArb: fc.Arbitrary<SidebarView> = fc.oneof(fc.constant('agencies' as const), fc.constant('agents' as const));

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 4: Entity selection preservation across view switches', () => {
  it('activeAgentId is never cleared by any view switch sequence (Req 7.5)', () => {
    fc.assert(
      fc.property(agentIdArb, fc.array(sidebarViewArb, { minLength: 1, maxLength: 10 }), (agentId, viewSequence) => {
        let state: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: null,
          activeAgentId: agentId,
          sidebarView: 'agents',
        };

        // Apply every view switch in the sequence
        for (const view of viewSequence) {
          state = handleViewChange(state, view);
        }

        // activeAgentId must survive all view switches
        expect(state.activeAgentId).toBe(agentId);
      }),
      { numRuns: 100 },
    );
  });

  it('activeAgencyId is preserved when switching agencies → agents → agencies (Req 7.4)', () => {
    fc.assert(
      fc.property(agencyIdArb, (agencyId) => {
        // Start in agencies view with an agency selected
        const initial: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: agencyId,
          activeAgentId: null,
          sidebarView: 'agencies',
        };

        // Switch to agents
        const afterAgents = handleViewChange(initial, 'agents');
        expect(afterAgents.activeAgencyId).toBe(agencyId);

        // Switch back to agencies
        const afterReturn = handleViewChange(afterAgents, 'agencies');
        expect(afterReturn.activeAgencyId).toBe(agencyId);
      }),
      { numRuns: 100 },
    );
  });

  it('activeAgencyId is preserved across any sequence of agency-preserving views (Req 7.4)', () => {
    fc.assert(
      fc.property(agencyIdArb, fc.array(agencyPreservingViewArb, { minLength: 1, maxLength: 10 }), (agencyId, viewSequence) => {
        let state: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: agencyId,
          activeAgentId: null,
          sidebarView: 'agencies',
        };

        for (const view of viewSequence) {
          state = handleViewChange(state, view);
        }

        // Agency selection survives switches between agencies and agents
        expect(state.activeAgencyId).toBe(agencyId);
      }),
      { numRuns: 100 },
    );
  });

  it('activeAgencyId is cleared when switching to conversations (Req 7.4)', () => {
    fc.assert(
      fc.property(agencyIdArb, (agencyId) => {
        const initial: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: agencyId,
          activeAgentId: null,
          sidebarView: 'agencies',
        };

        const afterConversations = handleViewChange(initial, 'conversations');
        expect(afterConversations.activeAgencyId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('activeAgencyId is cleared when switching to projects (Req 7.4)', () => {
    fc.assert(
      fc.property(agencyIdArb, (agencyId) => {
        const initial: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: agencyId,
          activeAgentId: null,
          sidebarView: 'agencies',
        };

        const afterProjects = handleViewChange(initial, 'projects');
        expect(afterProjects.activeAgencyId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('both entity selections are preserved simultaneously across agency-preserving views', () => {
    fc.assert(
      fc.property(agencyIdArb, agentIdArb, fc.array(agencyPreservingViewArb, { minLength: 1, maxLength: 10 }), (agencyId, agentId, viewSequence) => {
        let state: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: agencyId,
          activeAgentId: agentId,
          sidebarView: 'agencies',
        };

        for (const view of viewSequence) {
          state = handleViewChange(state, view);
        }

        // Both selections survive when only switching between agencies and agents
        expect(state.activeAgencyId).toBe(agencyId);
        expect(state.activeAgentId).toBe(agentId);
      }),
      { numRuns: 100 },
    );
  });

  it('activeAgentId survives even when activeAgencyId is cleared by conversations/projects', () => {
    fc.assert(
      fc.property(
        agencyIdArb,
        agentIdArb,
        fc.oneof(fc.constant('conversations' as const), fc.constant('projects' as const)),
        (agencyId, agentId, clearingView) => {
          const initial: ChatState = {
            activeConversationId: null,
            previousConversationId: null,
            activeAgencyId: agencyId,
            activeAgentId: agentId,
            sidebarView: 'agencies',
          };

          const afterSwitch = handleViewChange(initial, clearingView);

          // Agency is cleared
          expect(afterSwitch.activeAgencyId).toBeNull();
          // Agent persists
          expect(afterSwitch.activeAgentId).toBe(agentId);
        },
      ),
      { numRuns: 100 },
    );
  });
});
