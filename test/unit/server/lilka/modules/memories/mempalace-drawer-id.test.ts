import { expect, it } from 'bun:test';
import { mempalaceDrawerId, normalizeMemPalaceName } from '@/server/lilka/memories/domain/services/mempalace-drawer-id';

it('matches MemPalace3.9.0 v3 IDs for actual provider evidence and Python Unicode lengths', () => {
  expect(mempalaceDrawerId('validation', 'history', 'The synthetic validation fixture uses port 4567.'))
    .toBe('drawer_validation_history_0b506de120dd7bba0f6f4ad7');
  expect(mempalaceDrawerId('wing', 'room', 'ação 🧠|x')).toBe('drawer_wing_room_3eee8e0cb2cd61d8470da23d');
});

it('normalizes names exactly before deriving the provider record id', () => {
  // Golden produced by installed MemPalace3.9.0 sanitize_name + ids.py.
  expect(mempalaceDrawerId('  Mémoire  ', ' PB-17 ', 'evidence'))
    .toBe('drawer_Mémoire_PB-17_0ba16af3ae04bf0c623cae47');
  expect(normalizeMemPalaceName('\u0085\u001cPersonal\u0085')).toBe('Personal');
  expect(() => normalizeMemPalaceName('\ufeffPersonal')).toThrow('Invalid MemPalace name');
  expect(() => mempalaceDrawerId('_rules', 'backup', 'evidence')).toThrow('Invalid MemPalace name');
});
