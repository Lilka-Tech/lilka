import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

/**
 * Lilka Dark: near-black surfaces with a blue cast, blue accents and cool text.
 */
@Injectable()
export class LilkaDarkAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DARK_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Lilka Dark appearance theme — near-black blue surfaces, blue accents and cool text.',
      tokens: {
        '--lk-bg': '#05070b',
        '--lk-bg-2': '#080c12',
        '--lk-bg-3': '#0d131b',
        '--lk-panel': '#080c12',
        '--lk-border': '#151f2b',
        '--lk-border-strong': '#223244',
        '--lk-fg': '#e8eef5',
        '--lk-fg-2': '#aebdca',
        '--lk-fg-3': '#75879a',
        '--lk-fg-4': '#6b7d8f',
        '--lk-accent': '#5b9bd8',
        '--lk-accent-2': '#82b9ea',
        '--lk-accent-soft': '#0b1a2a',
        '--lk-ok': '#4fae7c',
        '--lk-run': '#7fb4e6',
        '--lk-err': '#e06c64',
        '--lk-info': '#6fb3d6',
      },
      background: {
        type: 'color',
        value: '#05070b',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#05070b',
          panel: '#080c12',
          sidebar: '#080c12',
          popover: '#0d131b',
        },
        highlight: {
          selection: '#122a40',
          focusRing: '#5b9bd8',
          hover: '#0d131b',
          active: '#151f2b',
        },
        semantic: {
          success: '#4fae7c',
          warning: '#c9a86a',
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
          'editor.background': '#080c12',
          'editor.foreground': '#e8eef5',
          'editor.selectionBackground': '#122a40',
          'editor.lineHighlightBackground': '#0b1119',
          'editorCursor.foreground': '#5b9bd8',
          'editor.findMatchBackground': '#1f4b73',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#080c12',
          activeLine: '#0b1119',
          changedLine: '#7fb4e6',
          addedLine: '#4fae7c',
          deletedLine: '#e06c64',
          searchMatch: '#5b9bd8',
        },
      },
      preview: {
        background: '#05070b',
        foreground: '#e8eef5',
        accent: '#5b9bd8',
      },
    };
  }
}
