import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

/**
 * Lilka Dark: the previous default charcoal theme adapted to the brand palette
 * (deep navy surfaces, ice-blue accent, cool light text).
 */
@Injectable()
export class LilkaDarkAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DARK_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Lilka Dark appearance theme — deep navy surfaces, ice-blue accent and cool text.',
      tokens: {
        '--lk-bg': '#0e1720',
        '--lk-bg-2': '#131f2a',
        '--lk-bg-3': '#1a2a37',
        '--lk-panel': '#131f2a',
        '--lk-border': '#243442',
        '--lk-border-strong': '#33485a',
        '--lk-fg': '#e6eef4',
        '--lk-fg-2': '#b3c2cd',
        '--lk-fg-3': '#7e93a2',
        '--lk-fg-4': '#748999',
        '--lk-accent': '#6ea3c9',
        '--lk-accent-2': '#8bbadb',
        '--lk-accent-soft': '#14293a',
        '--lk-ok': '#4fae7c',
        '--lk-run': '#d4a44a',
        '--lk-err': '#e06c64',
        '--lk-info': '#6fb3d6',
      },
      background: {
        type: 'color',
        value: '#0e1720',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#0e1720',
          panel: '#131f2a',
          sidebar: '#131f2a',
          popover: '#1a2a37',
        },
        highlight: {
          selection: '#1e3a4d',
          focusRing: '#6ea3c9',
          hover: '#1a2a37',
          active: '#243442',
        },
        semantic: {
          success: '#4fae7c',
          warning: '#d4a44a',
          danger: '#e06c64',
          info: '#6fb3d6',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#131f2a',
          'editor.foreground': '#e6eef4',
          'editor.selectionBackground': '#1e3a4d',
          'editor.lineHighlightBackground': '#16232e',
          'editorCursor.foreground': '#e6eef4',
          'editor.findMatchBackground': '#6ea3c9',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#131f2a',
          activeLine: '#16232e',
          changedLine: '#d4a44a',
          addedLine: '#4fae7c',
          deletedLine: '#e06c64',
          searchMatch: '#6ea3c9',
        },
      },
      preview: {
        background: '#0e1720',
        foreground: '#e6eef4',
        accent: '#6ea3c9',
      },
    };
  }
}
