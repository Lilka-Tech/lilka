import { Injectable } from '@nestjs/common';
import { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';

@Injectable()
export class DefaultAppearanceIconData {
  readonly name = AppearanceIconEntity.DEFAULT_NAME;

  create(): Partial<AppearanceIconEntity> {
    return {
      marketplaceId: null,
      name: this.name,
      description: 'Default Lilka file icon theme.',
      definition: {
        file: 'file',
        folder: 'folder',
        folderExpanded: 'folderOpen',
        fileExtensions: {
          css: 'css',
          html: 'html',
          js: 'javascript',
          json: 'json',
          jsx: 'react',
          md: 'markdown',
          ts: 'typescript',
          tsx: 'react',
        },
        fileNames: {
          'package.json': 'package',
          'tsconfig.json': 'typescript',
          'vite.config.ts': 'vite',
        },
        folderNames: this.createFolderNames(),
        folderNamesExpanded: this.createExpandedFolderNames(),
        languageIds: {
          css: 'css',
          html: 'html',
          javascript: 'javascript',
          json: 'json',
          markdown: 'markdown',
          typescript: 'typescript',
        },
      },
      assets: {},
      fallback: {
        file: 'file',
        folder: 'folder',
        folderOpen: 'folderOpen',
      },
    };
  }

  private createFolderNames(): Record<string, string> {
    return Object.fromEntries([
      ['node_modules', 'dependencyFolder'],
      ['src', 'sourceFolder'],
      ['test', 'testFolder'],
      ['tests', 'testFolder'],
    ]);
  }

  private createExpandedFolderNames(): Record<string, string> {
    return Object.fromEntries([
      ['node_modules', 'dependencyFolderOpen'],
      ['src', 'sourceFolderOpen'],
      ['test', 'testFolderOpen'],
      ['tests', 'testFolderOpen'],
    ]);
  }
}
