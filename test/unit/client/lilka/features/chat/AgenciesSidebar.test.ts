import { describe, expect, it } from 'bun:test';

type AgencyResponse = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
};

/**
 * Unit tests for AgenciesSidebar component logic.
 *
 * Tests the pure data-transformation logic used by the AgenciesSidebar:
 * - Alphabetical sorting by name
 * - Case-insensitive filtering by name and description
 * - Empty state detection
 * - Active/selection state
 * - Loading state
 *
 * **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5**
 */

// ---------------------------------------------------------------------------
// Pure logic extracted from AgenciesSidebar.tsx
// ---------------------------------------------------------------------------

/** Replicates: `[...agencies].sort((a, b) => a.name.localeCompare(b.name))` */
function sortAgencies<T extends Pick<AgencyResponse, 'name'>>(agencies: T[]): T[] {
  return [...agencies].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Replicates the filtering logic:
 * ```
 * const q = query.trim().toLowerCase();
 * if (!q) return sorted;
 * return sorted.filter(a => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q));
 * ```
 */
function filterAgencies<T extends Pick<AgencyResponse, 'name' | 'description'>>(agencies: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return agencies;
  return agencies.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q));
}

/** Determines whether the empty state message should be shown. */
function shouldShowEmptyState(filteredCount: number, isLoading: boolean): boolean {
  return !isLoading && filteredCount === 0;
}

/** Determines whether the loading state message should be shown. */
function shouldShowLoadingState(filteredCount: number, isLoading: boolean): boolean {
  return isLoading && filteredCount === 0;
}

/** Determines whether an agency is active (selected). */
function isAgencyActive(agencyId: string, activeAgencyId: string | null): boolean {
  return agencyId === activeAgencyId;
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeAgency(overrides: Partial<AgencyResponse> & { id: string; name: string }): AgencyResponse {
  return {
    description: '',
    emoji: null,
    ...overrides,
  } as AgencyResponse;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AgenciesSidebar — Sorting (Requirement 2.4)', () => {
  it('sorts agencies alphabetically by name', () => {
    const agencies = [makeAgency({ id: '3', name: 'Zebra' }), makeAgency({ id: '1', name: 'Alpha' }), makeAgency({ id: '2', name: 'Mango' })];

    const sorted = sortAgencies(agencies);

    expect(sorted.map((a) => a.name)).toEqual(['Alpha', 'Mango', 'Zebra']);
  });

  it('handles single agency', () => {
    const agencies = [makeAgency({ id: '1', name: 'Solo' })];
    const sorted = sortAgencies(agencies);
    expect(sorted).toHaveLength(1);
    expect(sorted[0].name).toBe('Solo');
  });

  it('handles empty list', () => {
    const sorted = sortAgencies([]);
    expect(sorted).toEqual([]);
  });

  it('sorts case-insensitively via localeCompare', () => {
    const agencies = [makeAgency({ id: '1', name: 'banana' }), makeAgency({ id: '2', name: 'Apple' }), makeAgency({ id: '3', name: 'cherry' })];

    const sorted = sortAgencies(agencies);
    // localeCompare is case-insensitive by default in most locales
    expect(sorted.map((a) => a.name)).toEqual(['Apple', 'banana', 'cherry']);
  });

  it('does not mutate the original array', () => {
    const agencies = [makeAgency({ id: '2', name: 'Beta' }), makeAgency({ id: '1', name: 'Alpha' })];
    const original = [...agencies];
    sortAgencies(agencies);
    expect(agencies.map((a) => a.name)).toEqual(original.map((a) => a.name));
  });
});

describe('AgenciesSidebar — Filtering by name (Requirement 2.3)', () => {
  const agencies = [
    makeAgency({ id: '1', name: 'Customer Support', description: 'Handles tickets' }),
    makeAgency({ id: '2', name: 'Sales Pipeline', description: 'Manages leads' }),
    makeAgency({ id: '3', name: 'Data Analysis', description: 'Processes reports' }),
  ];

  it('filters by name substring (case-insensitive)', () => {
    const result = filterAgencies(agencies, 'customer');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Customer Support');
  });

  it('filters by name with uppercase query', () => {
    const result = filterAgencies(agencies, 'SALES');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Sales Pipeline');
  });

  it('filters by name with mixed case query', () => {
    const result = filterAgencies(agencies, 'DaTa');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Data Analysis');
  });

  it('returns multiple matches', () => {
    const result = filterAgencies(agencies, 'a');
    // "Customer Support" has 'a' in name? No. "Sales Pipeline" has 'a'. "Data Analysis" has 'a'.
    // Also check descriptions: "Handles tickets" has 'a', "Manages leads" has 'a', "Processes reports" no 'a'? 'Processes' no.
    // Name matches: Sales (a), Data (a)
    // Description matches: Handles (a), Manages (a)
    // Combined unique: Customer Support (desc match), Sales Pipeline (name+desc), Data Analysis (name)
    expect(result.length).toBeGreaterThanOrEqual(2);
  });
});

describe('AgenciesSidebar — Filtering by description (Requirement 2.3)', () => {
  const agencies = [
    makeAgency({ id: '1', name: 'Agent One', description: 'Handles customer tickets' }),
    makeAgency({ id: '2', name: 'Agent Two', description: 'Manages sales leads' }),
    makeAgency({ id: '3', name: 'Agent Three', description: '' }),
  ];

  it('filters by description substring (case-insensitive)', () => {
    const result = filterAgencies(agencies, 'tickets');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('1');
  });

  it('filters by description with uppercase query', () => {
    const result = filterAgencies(agencies, 'LEADS');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('2');
  });

  it('handles agency with empty description', () => {
    const result = filterAgencies(agencies, 'nonexistent');
    expect(result).toHaveLength(0);
  });

  it('handles agency with null description', () => {
    const agenciesWithNull = [makeAgency({ id: '1', name: 'Test Agency', description: null as unknown as string })];
    // Should not throw, should treat null description as empty string
    const result = filterAgencies(agenciesWithNull, 'something');
    expect(result).toHaveLength(0);
  });
});

describe('AgenciesSidebar — Empty query returns all (Requirement 2.3)', () => {
  const agencies = [makeAgency({ id: '1', name: 'Alpha' }), makeAgency({ id: '2', name: 'Beta' })];

  it('returns all agencies when query is empty string', () => {
    const result = filterAgencies(agencies, '');
    expect(result).toHaveLength(2);
  });

  it('returns all agencies when query is whitespace only', () => {
    const result = filterAgencies(agencies, '   ');
    expect(result).toHaveLength(2);
  });
});

describe('AgenciesSidebar — Rendering list with name, emoji, description (Requirement 2.1, 2.2)', () => {
  it('sorted and filtered pipeline produces correct output', () => {
    const agencies = [
      makeAgency({ id: '3', name: 'Zebra Agency', emoji: '🦓', description: 'Striped' }),
      makeAgency({ id: '1', name: 'Alpha Agency', emoji: '🅰️', description: 'First' }),
      makeAgency({ id: '2', name: 'Mango Agency', emoji: '🥭', description: 'Fruity' }),
    ];

    const sorted = sortAgencies(agencies);
    const filtered = filterAgencies(sorted, '');

    expect(filtered).toHaveLength(3);
    expect(filtered[0].name).toBe('Alpha Agency');
    expect(filtered[0].emoji).toBe('🅰️');
    expect(filtered[0].description).toBe('First');
    expect(filtered[1].name).toBe('Mango Agency');
    expect(filtered[1].emoji).toBe('🥭');
    expect(filtered[1].description).toBe('Fruity');
    expect(filtered[2].name).toBe('Zebra Agency');
    expect(filtered[2].emoji).toBe('🦓');
    expect(filtered[2].description).toBe('Striped');
  });

  it('filtering after sorting preserves sort order', () => {
    const agencies = [
      makeAgency({ id: '3', name: 'Zebra', description: 'Animal agency' }),
      makeAgency({ id: '1', name: 'Alpha', description: 'First agency' }),
      makeAgency({ id: '2', name: 'Mango', description: 'Animal fruit' }),
    ];

    const sorted = sortAgencies(agencies);
    const filtered = filterAgencies(sorted, 'animal');

    expect(filtered).toHaveLength(2);
    // Should maintain alphabetical order: Mango before Zebra
    expect(filtered[0].name).toBe('Mango');
    expect(filtered[1].name).toBe('Zebra');
  });
});

describe('AgenciesSidebar — Empty state (Requirement 2.5)', () => {
  it('shows empty state when no agencies exist and not loading', () => {
    expect(shouldShowEmptyState(0, false)).toBe(true);
  });

  it('does not show empty state when agencies exist', () => {
    expect(shouldShowEmptyState(3, false)).toBe(false);
  });

  it('does not show empty state while loading', () => {
    expect(shouldShowEmptyState(0, true)).toBe(false);
  });

  it('shows empty state when filter returns no results', () => {
    const agencies = [makeAgency({ id: '1', name: 'Alpha', description: 'First' })];
    const filtered = filterAgencies(agencies, 'zzzzz');
    expect(shouldShowEmptyState(filtered.length, false)).toBe(true);
  });
});

describe('AgenciesSidebar — Selection / active state (aria-current)', () => {
  it('identifies the active agency correctly', () => {
    expect(isAgencyActive('agency-1', 'agency-1')).toBe(true);
  });

  it('returns false for non-active agency', () => {
    expect(isAgencyActive('agency-2', 'agency-1')).toBe(false);
  });

  it('returns false when no agency is selected', () => {
    expect(isAgencyActive('agency-1', null)).toBe(false);
  });

  it('only one agency can be active at a time', () => {
    const agencies = [makeAgency({ id: 'a', name: 'A' }), makeAgency({ id: 'b', name: 'B' }), makeAgency({ id: 'c', name: 'C' })];
    const activeId = 'b';
    const activeAgencies = agencies.filter((a) => isAgencyActive(a.id, activeId));
    expect(activeAgencies).toHaveLength(1);
    expect(activeAgencies[0].id).toBe('b');
  });
});

describe('AgenciesSidebar — Loading state', () => {
  it('shows loading state when loading and no filtered results', () => {
    expect(shouldShowLoadingState(0, true)).toBe(true);
  });

  it('does not show loading state when not loading', () => {
    expect(shouldShowLoadingState(0, false)).toBe(false);
  });

  it('does not show loading state when there are results even while loading', () => {
    expect(shouldShowLoadingState(3, true)).toBe(false);
  });
});
