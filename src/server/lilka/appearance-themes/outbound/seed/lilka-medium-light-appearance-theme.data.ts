import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class LilkaMediumLightAppearanceThemeData {
  readonly name = AppearanceThemeEntity.MEDIUM_LIGHT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Tema prateado da Lilka com superfícies neutras mais densas e acentos em grafite.',
      tokens: {
        '--lk-bg': '#c6cad0',
        '--lk-bg-2': '#babfc6',
        '--lk-bg-3': '#adb3bb',
        '--lk-panel': '#d2d6dc',
        '--lk-border': '#9aa1aa',
        '--lk-border-strong': '#828a94',
        '--lk-fg': '#1a1c20',
        '--lk-fg-2': '#3a3e44',
        '--lk-fg-3': '#41454b',
        '--lk-fg-4': '#5c6169',
        '--lk-accent': '#434952',
        '--lk-accent-2': '#32363d',
        '--lk-accent-soft': '#a8aeb6',
        '--lk-ok': '#124c2a',
        '--lk-run': '#5c3d00',
        '--lk-err': '#7d1d1a',
        '--lk-info': '#174354',
      },
      background: {
        type: 'color',
        value: '#c6cad0',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#c6cad0',
          panel: '#d2d6dc',
          sidebar: '#babfc6',
          popover: '#d2d6dc',
        },
        highlight: {
          selection: '#a8aeb6',
          focusRing: '#434952',
          hover: '#b4b9c0',
          active: '#a8aeb6',
        },
        semantic: {
          success: '#124c2a',
          warning: '#5c3d00',
          danger: '#7d1d1a',
          info: '#174354',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#cacdd3',
          'editor.foreground': '#1a1c20',
          'editor.selectionBackground': '#9aa3ad',
          'editor.lineHighlightBackground': '#babfc6',
          'editorCursor.foreground': '#32363d',
          'editor.findMatchBackground': '#9099a3',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#babfc6',
          activeLine: '#b4b9c0',
          changedLine: '#5c3d00',
          addedLine: '#124c2a',
          deletedLine: '#7d1d1a',
          searchMatch: '#434952',
        },
      },
      preview: {
        background: '#c6cad0',
        foreground: '#1a1c20',
        accent: '#434952',
      },
    };
  }
}
