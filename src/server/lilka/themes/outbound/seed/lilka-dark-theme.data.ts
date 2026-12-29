import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

/**
 * Lilka Dark: pure black (#000000) canvas, flat charcoal surfaces (#111111)
 * and a single chartreuse (#CBD500) accent.
 */
@Injectable()
export class LilkaDarkAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DARK_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Lilka Dark appearance theme — pure black (#000000) canvas, flat charcoal surfaces (#111111) and single chartreuse (#CBD500) accent.',
      tokens: {
        '--lk-bg': '#000000',
        '--lk-bg-2': '#111111',
        '--lk-bg-3': '#1a1a1a',
        '--lk-panel': '#111111',
        '--lk-border': '#1f1f1f',
        '--lk-border-strong': '#262626',
        '--lk-fg': '#f2f2f2',
        '--lk-fg-2': '#c8c8c8',
        '--lk-fg-3': '#8a8a8a',
        '--lk-fg-4': '#6b6b6b',
        '--lk-accent': '#cbd500',
        '--lk-accent-2': '#dde722',
        '--lk-accent-soft': '#1a1e00',
        '--lk-ok': '#68b074',
        '--lk-run': '#cbd500',
        '--lk-err': '#ee6b6b',
        '--lk-info': '#c8c8c8',
      },
      background: {
        type: 'color',
        value: '#000000',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#000000',
          panel: '#111111',
          sidebar: '#0a0a0a',
          popover: '#111111',
        },
        highlight: {
          selection: '#262b00',
          focusRing: '#cbd500',
          hover: '#1a1a1a',
          active: '#1f1f1f',
        },
        semantic: {
          success: '#68b074',
          warning: '#cbd500',
          danger: '#ee6b6b',
          info: '#c8c8c8',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#111111',
          'editor.foreground': '#f2f2f2',
          'editor.selectionBackground': '#262b00',
          'editor.lineHighlightBackground': '#1a1a1a',
          'editorCursor.foreground': '#cbd500',
          'editor.findMatchBackground': '#3d4500',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#111111',
          activeLine: '#1a1a1a',
          changedLine: '#cbd500',
          addedLine: '#68b074',
          deletedLine: '#ee6b6b',
          searchMatch: '#cbd500',
        },
      },
      preview: {
        background: '#000000',
        foreground: '#f2f2f2',
        accent: '#cbd500',
      },
    };
  }
}
