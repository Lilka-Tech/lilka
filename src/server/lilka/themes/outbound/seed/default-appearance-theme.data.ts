import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

/**
 * The default Lilka theme: flat light paper (#F2F2F2), pure black ink,
 * moss green operational accents and chartreuse (#CBD500) CTAs.
 */
@Injectable()
export class DefaultAppearanceThemeData {
  readonly name = AppearanceThemeEntity.DEFAULT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Lilka Default appearance theme — flat light paper (#F2F2F2), pure black ink, moss operational accents and chartreuse (#CBD500) CTAs.',
      tokens: {
        '--lk-bg': '#f2f2f2',
        '--lk-bg-2': '#e8e8e8',
        '--lk-bg-3': '#dcdcdc',
        '--lk-panel': '#ffffff',
        '--lk-border': '#d4d4d4',
        '--lk-border-strong': '#b8b8b8',
        '--lk-fg': '#000000',
        '--lk-fg-2': '#333333',
        '--lk-fg-3': '#525252',
        '--lk-fg-4': '#666666',
        '--lk-accent': '#cbd500',
        '--lk-accent-2': '#b4be00',
        '--lk-accent-soft': '#eef2b8',
        '--lk-ok': '#386641',
        '--lk-run': '#6b5200',
        '--lk-err': '#b83232',
        '--lk-info': '#386641',
      },
      background: {
        type: 'color',
        value: '#f2f2f2',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#f2f2f2',
          panel: '#ffffff',
          sidebar: '#e8e8e8',
          popover: '#ffffff',
        },
        highlight: {
          selection: '#eef2b8',
          focusRing: '#386641',
          hover: '#e8e8e8',
          active: '#dcdcdc',
        },
        semantic: {
          success: '#386641',
          warning: '#6b5200',
          danger: '#b83232',
          info: '#386641',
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
          'editor.foreground': '#000000',
          'editor.selectionBackground': '#eef2b8',
          'editor.lineHighlightBackground': '#f2f2f2',
          'editorCursor.foreground': '#386641',
          'editor.findMatchBackground': '#e2e894',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#f2f2f2',
          activeLine: '#e8e8e8',
          changedLine: '#6b5200',
          addedLine: '#386641',
          deletedLine: '#b83232',
          searchMatch: '#cbd500',
        },
      },
      preview: {
        background: '#f2f2f2',
        foreground: '#000000',
        accent: '#cbd500',
      },
    };
  }
}
