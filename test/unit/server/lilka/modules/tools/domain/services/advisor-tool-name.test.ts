import { describe, expect, it } from 'bun:test';
import {
  ADVISOR_TOOL_PREFIX,
  advisorToolName,
  advisorToolNamesFor,
  advisorToolNameWithId,
  isAdvisorToolName,
  slugifyAdvisorName,
} from '@/server/lilka/tools/domain/services/advisor-tool-name';

describe('advisor-tool-name', () => {
  describe('slugifyAdvisorName', () => {
    it('lowercases and collapses non-alphanumerics to single underscores', () => {
      expect(slugifyAdvisorName('Architect')).toBe('architect');
      expect(slugifyAdvisorName('Discovery Lead')).toBe('discovery_lead');
      expect(slugifyAdvisorName('  Multi   Space  ')).toBe('multi_space');
      expect(slugifyAdvisorName('Front-End / QA!')).toBe('front_end_qa');
    });

    it('strips diacritics', () => {
      expect(slugifyAdvisorName('Análise Técnica')).toBe('analise_tecnica');
    });

    it('falls back to "advisor" for degenerate names', () => {
      expect(slugifyAdvisorName('')).toBe('advisor');
      expect(slugifyAdvisorName('   ')).toBe('advisor');
      expect(slugifyAdvisorName('!!!')).toBe('advisor');
    });
  });

  describe('advisorToolName', () => {
    it('produces ask_advisor_<slug>', () => {
      expect(advisorToolName({ id: 'a1', name: 'Architect' })).toBe('ask_advisor_architect');
      expect(advisorToolName({ id: 'a2', name: 'Discovery' })).toBe('ask_advisor_discovery');
    });
  });

  describe('advisorToolNameWithId', () => {
    it('appends a 6-char id suffix without dashes', () => {
      expect(advisorToolNameWithId({ id: 'a1b2c3d4-0000-0000-0000-000000000000', name: 'Architect' })).toBe('ask_advisor_architect_a1b2c3');
    });
  });

  describe('isAdvisorToolName', () => {
    it('detects advisor tool names by prefix', () => {
      expect(isAdvisorToolName('ask_advisor_architect')).toBe(true);
      expect(isAdvisorToolName('ask_advisor_architect_a1b2c3')).toBe(true);
    });

    it('rejects the bare prefix and non-advisor names', () => {
      expect(isAdvisorToolName(ADVISOR_TOOL_PREFIX)).toBe(false);
      expect(isAdvisorToolName('ask_advisor')).toBe(false);
      expect(isAdvisorToolName('spawn_subagent')).toBe(false);
      expect(isAdvisorToolName('file_read')).toBe(false);
    });
  });

  describe('advisorToolNamesFor', () => {
    it('keeps base names when there is no collision', () => {
      const map = advisorToolNamesFor([
        { id: 'a1', name: 'Architect' },
        { id: 'a2', name: 'Discovery' },
      ]);
      expect(map.get('a1')).toBe('ask_advisor_architect');
      expect(map.get('a2')).toBe('ask_advisor_discovery');
    });

    it('disambiguates ALL colliding agents deterministically regardless of order', () => {
      const agents = [
        { id: 'aaaaaa11-0000-0000-0000-000000000000', name: 'Architect' },
        { id: 'bbbbbb22-0000-0000-0000-000000000000', name: 'architect' },
      ];
      const forward = advisorToolNamesFor(agents);
      const reversed = advisorToolNamesFor([...agents].reverse());
      expect(forward.get(agents[0].id)).toBe('ask_advisor_architect_aaaaaa');
      expect(forward.get(agents[1].id)).toBe('ask_advisor_architect_bbbbbb');
      // Order independence
      expect(reversed.get(agents[0].id)).toBe(forward.get(agents[0].id));
      expect(reversed.get(agents[1].id)).toBe(forward.get(agents[1].id));
    });

    it('produces unique names across the set', () => {
      const map = advisorToolNamesFor([
        { id: 'a1', name: 'Same' },
        { id: 'a2', name: 'Same' },
        { id: 'a3', name: 'Other' },
      ]);
      const values = [...map.values()];
      expect(new Set(values).size).toBe(values.length);
    });
  });
});
