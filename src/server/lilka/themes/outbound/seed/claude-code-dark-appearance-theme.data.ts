import { Injectable } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';

@Injectable()
export class ClaudeCodeDarkAppearanceThemeData {
  readonly name = AppearanceThemeEntity.CLAUDE_CODE_DARK_NAME;

  create(): Partial<AppearanceThemeEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Claude Code dark — warm gray surfaces, soft gray text, Anthropic coral accent.',
      tokens: {
        '--lk-bg': '#2a2a28',
        '--lk-bg-2': '#323230',
        '--lk-bg-3': '#3a3a37',
        '--lk-panel': '#323230',
        '--lk-border': '#4a4a47',
        '--lk-border-strong': '#5f5f5b',
        '--lk-fg': '#d8d8d4',
        '--lk-fg-2': '#aeaeaa',
        '--lk-fg-3': '#868682',
        '--lk-fg-4': '#63635f',
        '--lk-accent': '#d97757',
        '--lk-accent-2': '#e8956f',
        '--lk-accent-soft': '#3d322c',
        '--lk-ok': '#6bbd8a',
        '--lk-run': '#d4a656',
        '--lk-err': '#e06c6c',
        '--lk-info': '#8ebfd9',
      },
      background: {
        type: 'color',
        value: '#2a2a28',
        image: null,
        texture: null,
        opacity: 1,
        fit: 'cover',
        repeat: 'no-repeat',
        position: 'center',
      },
      ui: {
        surface: {
          app: '#2a2a28',
          panel: '#323230',
          sidebar: '#323230',
          popover: '#3a3a37',
        },
        highlight: {
          selection: '#3d322c',
          focusRing: '#d97757',
          hover: '#3a3a37',
          active: '#4a4a47',
        },
        semantic: {
          success: '#6bbd8a',
          warning: '#d4a656',
          danger: '#e06c6c',
          info: '#8ebfd9',
        },
      },
      editor: {
        source: 'lilka',
        compatibility: {
          vscodeTheme: true,
          openVsx: true,
        },
        colors: {
          'editor.background': '#323230',
          'editor.foreground': '#d8d8d4',
          'editor.selectionBackground': '#4a3a34',
          'editor.lineHighlightBackground': '#3a3a37',
          'editorCursor.foreground': '#d97757',
          'editor.findMatchBackground': '#5c4035',
        },
        tokenColors: [],
        codeSpace: {
          gutter: '#323230',
          activeLine: '#3a3a37',
          changedLine: '#d4a656',
          addedLine: '#6bbd8a',
          deletedLine: '#e06c6c',
          searchMatch: '#d97757',
        },
      },
      preview: {
        background: '#2a2a28',
        foreground: '#d8d8d4',
        accent: '#d97757',
      },
    };
  }
}
