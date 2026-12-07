import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

/**
 * The default Lilka theme: a serene, icy blue-gray light palette taken from the
 * brand direction (soft sky surfaces, ink-navy text, steel-blue accent).
 */
@Injectable()
export class DefaultAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DEFAULT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Lilka Default appearance theme — serene icy surfaces, ink-navy text and a steel-blue accent.',
      tokens: {
        '--lk-bg': '#f2f6f9',
        '--lk-bg-2': '#e9eff4',
        '--lk-bg-3': '#dfe8ee',
        '--lk-panel': '#ffffff',
        '--lk-border': '#d9e3ea',
        '--lk-border-strong': '#c3d1da',
        '--lk-fg': '#17242f',
        '--lk-fg-2': '#3f5361',
        '--lk-fg-3': '#52657a',
        '--lk-fg-4': '#5f7284',
        '--lk-accent': '#1e3a4f',
        '--lk-accent-2': '#2c5570',
        '--lk-accent-soft': '#e3edf3',
        '--lk-ok': '#2c724f',
        '--lk-run': '#8a5e18',
        '--lk-err': '#b3453e',
        '--lk-info': '#2f6f8f',
      },
      background: {
        type: 'color',
        value: '#f2f6f9',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#f2f6f9',
          panel: '#ffffff',
          sidebar: '#e9eff4',
          popover: '#ffffff',
        },
        highlight: {
          selection: '#d8e6ef',
          focusRing: '#1e3a4f',
          hover: '#e9eff4',
          active: '#dfe8ee',
        },
        semantic: {
          success: '#2c724f',
          warning: '#8a5e18',
          danger: '#b3453e',
          info: '#2f6f8f',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#ffffff',
          'editor.foreground': '#17242f',
          'editor.selectionBackground': '#d8e6ef',
          'editor.lineHighlightBackground': '#f7fafc',
          'editorCursor.foreground': '#1e3a4f',
          'editor.findMatchBackground': '#cfe2ee',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#f7fafc',
          activeLine: '#eef3f7',
          changedLine: '#8a5e18',
          addedLine: '#2c724f',
          deletedLine: '#b3453e',
          searchMatch: '#1e3a4f',
        },
      },
      preview: {
        background: '#f2f6f9',
        foreground: '#17242f',
        accent: '#1e3a4f',
      },
    };
  }
}
