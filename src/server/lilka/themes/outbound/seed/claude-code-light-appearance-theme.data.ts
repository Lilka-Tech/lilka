import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class ClaudeCodeLightAppearanceThemeData {
  readonly name = AppearanceThemeEntity.CLAUDE_CODE_LIGHT_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Claude Code light — warm gray surfaces, charcoal text, Anthropic coral accent.',
      tokens: {
        '--lk-bg': '#e4e4e1',
        '--lk-bg-2': '#dcdcd8',
        '--lk-bg-3': '#d2d2ce',
        '--lk-panel': '#ebebea',
        '--lk-border': '#c8c8c3',
        '--lk-border-strong': '#b0b0ab',
        '--lk-fg': '#3a3a37',
        '--lk-fg-2': '#575754',
        '--lk-fg-3': '#737370',
        '--lk-fg-4': '#91918d',
        '--lk-accent': '#c15f3f',
        '--lk-accent-2': '#d97757',
        '--lk-accent-soft': '#e8d5cc',
        '--lk-ok': '#2f7a4f',
        '--lk-run': '#9a6700',
        '--lk-err': '#c43838',
        '--lk-info': '#176b87',
      },
      background: {
        type: 'color',
        value: '#e4e4e1',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#e4e4e1',
          panel: '#ebebea',
          sidebar: '#dcdcd8',
          popover: '#ebebea',
        },
        highlight: {
          selection: '#e8d5cc',
          focusRing: '#c15f3f',
          hover: '#dcdcd8',
          active: '#d2d2ce',
        },
        semantic: {
          success: '#2f7a4f',
          warning: '#9a6700',
          danger: '#c43838',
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
          'editor.background': '#ebebea',
          'editor.foreground': '#3a3a37',
          'editor.selectionBackground': '#dcc9bf',
          'editor.lineHighlightBackground': '#dcdcd8',
          'editorCursor.foreground': '#c15f3f',
          'editor.findMatchBackground': '#e0b09c',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#dcdcd8',
          activeLine: '#dcdcd8',
          changedLine: '#9a6700',
          addedLine: '#2f7a4f',
          deletedLine: '#c43838',
          searchMatch: '#c15f3f',
        },
      },
      preview: {
        background: '#e4e4e1',
        foreground: '#3a3a37',
        accent: '#c15f3f',
      },
    };
  }
}
