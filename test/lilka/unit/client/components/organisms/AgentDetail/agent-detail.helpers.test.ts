import { describe, expect, it } from 'bun:test';
import {
  buildUpdatedSkillIds,
  buildUpdatedToolPermissions,
  getToolPermissionState,
  sortAndFilterByName,
} from '@/client/lilka/features/cowork/components/organisms/AgentDetail/agent-detail.helpers';

describe('agent-detail.helpers', () => {
  it('returns denied when no permission exists', () => {
    expect(getToolPermissionState([], 'tool-1')).toBe('denied');
  });

  it('maps permission records to state', () => {
    expect(getToolPermissionState([{ toolId: 'tool-1', needsApproval: false }], 'tool-1')).toBe(
      'allowed',
    );
    expect(getToolPermissionState([{ toolId: 'tool-1', needsApproval: true }], 'tool-1')).toBe(
      'ask',
    );
  });

  it('builds updated tool permissions when toggling state', () => {
    expect(buildUpdatedToolPermissions([], 'tool-1', 'allowed')).toEqual([
      { toolId: 'tool-1', needsApproval: false },
    ]);
    expect(
      buildUpdatedToolPermissions([{ toolId: 'tool-1', needsApproval: false }], 'tool-1', 'denied'),
    ).toEqual([]);
  });

  it('builds updated skill ids when toggling skill state', () => {
    expect(buildUpdatedSkillIds([{ id: 'skill-1' }], 'skill-2', true)).toEqual([
      'skill-1',
      'skill-2',
    ]);
    expect(buildUpdatedSkillIds([{ id: 'skill-1' }, { id: 'skill-2' }], 'skill-2', false)).toEqual([
      'skill-1',
    ]);
  });

  it('sorts and filters by name', () => {
    const items = [
      { id: '2', name: 'Zulu' },
      { id: '1', name: 'Alpha' },
    ];

    expect(sortAndFilterByName(items, '')).toEqual([
      { id: '1', name: 'Alpha' },
      { id: '2', name: 'Zulu' },
    ]);
    expect(sortAndFilterByName(items, 'alp')).toEqual([{ id: '1', name: 'Alpha' }]);
  });
});
