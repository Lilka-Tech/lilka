import { describe, expect, it } from 'bun:test';
import { matchFastDesktopReflex } from '@/server/lilka/handoff/domain/engine/handoff-fast-reflex';

const RUNNING_APPS = [
  { name: 'Zed', bundleId: 'dev.zed.Zed', active: true },
  { name: 'Electron', bundleId: 'com.github.Electron', active: false },
  { name: 'Google Chrome', bundleId: 'com.google.Chrome', active: false },
  { name: 'Finder', bundleId: 'com.apple.finder', active: false },
];

describe('matchFastDesktopReflex (Tier-0 < 5ms OS reflex)', () => {
  it('resolves minimizing Lilka while another app is active to command+m on Electron', () => {
    const match = matchFastDesktopReflex(
      'Eu quero que você minimize a aba do Lilka, que é a aba que está na metade esquerda da minha tela.',
      { bundleId: 'dev.zed.Zed', appName: 'Zed', pid: 1 },
      RUNNING_APPS,
    );
    expect(match).not.toBeNull();
    expect(match?.intent).toBe('minimize_window');
    expect(match?.action).toEqual({
      kind: 'press_key',
      key: 'm',
      modifiers: ['command'],
      app: 'Electron',
    });
  });

  it('resolves common window, tab, edit, and scroll commands in PT-BR and EN', () => {
    const active = { bundleId: 'com.google.Chrome', appName: 'Google Chrome', pid: 2 };
    expect(matchFastDesktopReflex('Abre uma nova aba', active, RUNNING_APPS)?.action).toEqual({
      kind: 'press_key',
      key: 't',
      modifiers: ['command'],
      app: 'Google Chrome',
    });
    expect(matchFastDesktopReflex('Rola pra baixo', active, RUNNING_APPS)?.action).toEqual({
      kind: 'scroll',
      deltaY: -480,
      app: 'Google Chrome',
    });
    expect(matchFastDesktopReflex('Desfaz isso', active, RUNNING_APPS)?.action).toEqual({
      kind: 'press_key',
      key: 'z',
      modifiers: ['command'],
      app: 'Google Chrome',
    });
    expect(matchFastDesktopReflex('Hide Chrome', { bundleId: 'dev.zed.Zed', appName: 'Zed', pid: 1 }, RUNNING_APPS)?.action).toEqual({
      kind: 'press_key',
      key: 'h',
      modifiers: ['command'],
      app: 'Google Chrome',
    });
  });

  it('yields compound, clicking, typing, or destructive commands to Laya/LLM', () => {
    const active = { bundleId: 'com.google.Chrome', appName: 'Google Chrome', pid: 2 };
    expect(matchFastDesktopReflex('Abre uma nova aba e digite github.com', active, RUNNING_APPS)).toBeNull();
    expect(matchFastDesktopReflex('Clique no botão Salvar', active, RUNNING_APPS)).toBeNull();
    expect(matchFastDesktopReflex('Onde fica o botão de configurações?', active, RUNNING_APPS)).toBeNull();
    expect(matchFastDesktopReflex('Apague tudo e salve', active, RUNNING_APPS)).toBeNull();
  });
});
