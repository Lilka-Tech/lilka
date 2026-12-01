import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class LilkaLightAppearanceThemeData {
  readonly name = AppearanceThemeEntity.LIGHT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Light Lilka appearance theme with crisp neutral surfaces and a focused lilac accent.',
      tokens: {
        '--lk-bg': '#fcfcfd',
        '--lk-bg-2': '#f7f6f8',
        '--lk-bg-3': '#efedf2',
        '--lk-panel': '#ffffff',
        '--lk-border': '#dedbe3',
        '--lk-border-strong': '#c9c4d0',
        '--lk-fg': '#26232a',
        '--lk-fg-2': '#514b59',
        '--lk-fg-3': '#716979',
        '--lk-fg-4': '#8d8595',
        '--lk-accent': '#7651a8',
        '--lk-accent-2': '#654092',
        '--lk-accent-soft': '#eee7f6',
        '--lk-ok': '#247a4b',
        '--lk-run': '#9a6700',
        '--lk-err': '#c4322b',
        '--lk-info': '#176b87',
      },
      background: {
        type: 'color',
        value: '#fcfcfd',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#fcfcfd',
          panel: '#ffffff',
          sidebar: '#f7f6f8',
          popover: '#ffffff',
        },
        highlight: {
          selection: '#eee7f6',
          focusRing: '#7651a8',
          hover: '#f2eff4',
          active: '#e7e3ea',
        },
        semantic: {
          success: '#247a4b',
          warning: '#9a6700',
          danger: '#c4322b',
          info: '#176b87',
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
          'editor.foreground': '#26232a',
          'editor.selectionBackground': '#ded0ee',
          'editor.lineHighlightBackground': '#f7f6f8',
          'editorCursor.foreground': '#654092',
          'editor.findMatchBackground': '#d9c5ef',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#f7f6f8',
          activeLine: '#f2eff4',
          changedLine: '#9a6700',
          addedLine: '#247a4b',
          deletedLine: '#c4322b',
          searchMatch: '#7651a8',
        },
      },
      preview: {
        background: '#fcfcfd',
        foreground: '#26232a',
        accent: '#7651a8',
      },
    };
  }
}
