import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class LilkaDarkAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DARK_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Dark theme inspired by Cursor and Vercel — near-black surfaces, zinc borders, and a crisp blue accent.',
      tokens: {
        '--lk-bg': '#0a0a0a',
        '--lk-bg-2': '#111111',
        '--lk-bg-3': '#171717',
        '--lk-panel': '#141414',
        '--lk-border': '#262626',
        '--lk-border-strong': '#404040',
        '--lk-fg': '#ededed',
        '--lk-fg-2': '#a1a1a1',
        '--lk-fg-3': '#737373',
        '--lk-fg-4': '#525252',
        '--lk-accent': '#0070f3',
        '--lk-accent-2': '#3291ff',
        '--lk-accent-soft': '#0d2847',
        '--lk-ok': '#22c55e',
        '--lk-run': '#eab308',
        '--lk-err': '#ef4444',
        '--lk-info': '#38bdf8',
      },
      background: {
        type: 'color',
        value: '#0a0a0a',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#0a0a0a',
          panel: '#141414',
          sidebar: '#111111',
          popover: '#171717',
        },
        highlight: {
          selection: '#1f3a5f',
          focusRing: '#0070f3',
          hover: '#1f1f1f',
          active: '#262626',
        },
        semantic: {
          success: '#22c55e',
          warning: '#eab308',
          danger: '#ef4444',
          info: '#38bdf8',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#181818',
          'editor.foreground': '#d4d4d4',
          'editor.selectionBackground': '#264f78',
          'editor.lineHighlightBackground': '#1f1f1f',
          'editorCursor.foreground': '#ededed',
          'editor.findMatchBackground': '#0070f3',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#141414',
          activeLine: '#1f1f1f',
          changedLine: '#eab308',
          addedLine: '#22c55e',
          deletedLine: '#ef4444',
          searchMatch: '#0070f3',
        },
      },
      preview: {
        background: '#0a0a0a',
        foreground: '#ededed',
        accent: '#0070f3',
      },
    };
  }
}
