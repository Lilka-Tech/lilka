import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';

/**
 * Property 3: Conversation restoration on view switch
 *
 * **Validates: Requirements 6.3, 7.2, 7.3**
 *
 * For any active conversation ID and any non-conversation sidebar view
 * (`'agencies' | 'agents'`), switching to that view and then switching back
 * to `'conversations'` should restore the original active conversation ID.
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
  sidebarView: SidebarView;
}

// ---------------------------------------------------------------------------
// Pure state transition function mirroring handleSidebarViewChange
// ---------------------------------------------------------------------------

/**
 * Mirrors the state transition logic from `handleSidebarViewChange` in ChatPage.
 * This is a pure function that takes the current state and the next view,
 * and returns the new state.
 */
function handleViewChange(state: ChatState, nextView: SidebarView): ChatState {
  const next = { ...state, sidebarView: nextView };

  if (nextView === 'conversations') {
    // Restore previous conversation when switching back from agencies or agents (Req 7.2, 7.3)
    if (state.previousConversationId) {
      next.activeConversationId = state.previousConversationId;
    }
    next.activeAgencyId = null;
    next.previousConversationId = null;
  } else if (nextView === 'agencies') {
    // Save current conversation so we can restore it when switching back (Req 7.2)
    if (state.activeConversationId) {
      next.previousConversationId = state.activeConversationId;
    }
  } else if (nextView === 'agents') {
    // Save current conversation so we can restore it when switching back (Req 7.3)
    if (state.activeConversationId) {
      next.previousConversationId = state.activeConversationId;
    }
  } else if (nextView === 'projects') {
    // Clear agency state when switching to projects
    next.activeAgencyId = null;
    next.previousConversationId = null;
  }

  return next;
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/** Generates a random conversation ID (UUID format). */
const conversationIdArb: fc.Arbitrary<string> = fc.uuid();

/** Generates a random non-conversation sidebar view that saves/restores conversations. */
const nonConversationViewArb: fc.Arbitrary<SidebarView> = fc.oneof(fc.constant('agencies' as const), fc.constant('agents' as const));

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('Property 3: Conversation restoration on view switch', () => {
  it('switching to a non-conversation view and back restores the original conversation ID', () => {
    fc.assert(
      fc.property(conversationIdArb, nonConversationViewArb, (conversationId, intermediateView) => {
        // Start with an active conversation in conversations view
        const initial: ChatState = {
          activeConversationId: conversationId,
          previousConversationId: null,
          activeAgencyId: null,
          sidebarView: 'conversations',
        };

        // Step 1: Switch to the non-conversation view (agencies or agents)
        const afterSwitch = handleViewChange(initial, intermediateView);

        // The conversation ID should be saved as previousConversationId
        expect(afterSwitch.previousConversationId).toBe(conversationId);
        expect(afterSwitch.sidebarView).toBe(intermediateView);

        // Step 2: Switch back to conversations
        const afterReturn = handleViewChange(afterSwitch, 'conversations');

        // The original conversation ID should be restored
        expect(afterReturn.activeConversationId).toBe(conversationId);
        expect(afterReturn.previousConversationId).toBeNull();
        expect(afterReturn.sidebarView).toBe('conversations');
      }),
      { numRuns: 100 },
    );
  });

  it('switching away saves the conversation ID in previousConversationId', () => {
    fc.assert(
      fc.property(conversationIdArb, nonConversationViewArb, (conversationId, targetView) => {
        const initial: ChatState = {
          activeConversationId: conversationId,
          previousConversationId: null,
          activeAgencyId: null,
          sidebarView: 'conversations',
        };

        const afterSwitch = handleViewChange(initial, targetView);

        expect(afterSwitch.previousConversationId).toBe(conversationId);
      }),
      { numRuns: 100 },
    );
  });

  it('switching back to conversations clears previousConversationId', () => {
    fc.assert(
      fc.property(conversationIdArb, nonConversationViewArb, (conversationId, intermediateView) => {
        const initial: ChatState = {
          activeConversationId: conversationId,
          previousConversationId: null,
          activeAgencyId: null,
          sidebarView: 'conversations',
        };

        const afterSwitch = handleViewChange(initial, intermediateView);
        const afterReturn = handleViewChange(afterSwitch, 'conversations');

        expect(afterReturn.previousConversationId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('switching back to conversations clears activeAgencyId', () => {
    fc.assert(
      fc.property(conversationIdArb, (conversationId) => {
        const initial: ChatState = {
          activeConversationId: conversationId,
          previousConversationId: null,
          activeAgencyId: null,
          sidebarView: 'conversations',
        };

        // Switch to agencies
        const afterSwitch = handleViewChange(initial, 'agencies');
        // Simulate selecting an agency (external action, not part of handleViewChange)
        const withAgency: ChatState = { ...afterSwitch, activeAgencyId: 'some-agency-id' };
        // Switch back to conversations
        const afterReturn = handleViewChange(withAgency, 'conversations');

        expect(afterReturn.activeAgencyId).toBeNull();
        expect(afterReturn.activeConversationId).toBe(conversationId);
      }),
      { numRuns: 100 },
    );
  });

  it('when no active conversation exists, switching away does not overwrite previousConversationId', () => {
    fc.assert(
      fc.property(nonConversationViewArb, (targetView) => {
        const initial: ChatState = {
          activeConversationId: null,
          previousConversationId: null,
          activeAgencyId: null,
          sidebarView: 'conversations',
        };

        const afterSwitch = handleViewChange(initial, targetView);

        // previousConversationId should remain null since there was no active conversation
        expect(afterSwitch.previousConversationId).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
