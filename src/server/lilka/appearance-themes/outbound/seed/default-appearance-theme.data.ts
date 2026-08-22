import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class DefaultAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DEFAULT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Default Lilka appearance theme — soft charcoal surfaces, zinc borders, and a crisp blue accent.',
      tokens: {
        '--lk-bg': '#1e1e1e',
        '--lk-bg-2': '#252526',
        '--lk-bg-3': '#2d2d30',
        '--lk-panel': '#252526',
        '--lk-border': '#3e3e42',
        '--lk-border-strong': '#5a5a5a',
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
        value: '#1e1e1e',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#1e1e1e',
          panel: '#252526',
          sidebar: '#252526',
          popover: '#2d2d30',
        },
        highlight: {
          selection: '#1f3a5f',
          focusRing: '#0070f3',
          hover: '#2a2d2e',
          active: '#3e3e42',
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
          'editor.background': '#252526',
          'editor.foreground': '#d4d4d4',
          'editor.selectionBackground': '#264f78',
          'editor.lineHighlightBackground': '#2a2d2e',
          'editorCursor.foreground': '#ededed',
          'editor.findMatchBackground': '#0070f3',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#252526',
          activeLine: '#2a2d2e',
          changedLine: '#eab308',
          addedLine: '#22c55e',
          deletedLine: '#ef4444',
          searchMatch: '#0070f3',
        },
      },
      preview: {
        background: '#1e1e1e',
        foreground: '#ededed',
        accent: '#0070f3',
      },
    };
  }
}
