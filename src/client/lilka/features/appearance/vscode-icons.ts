export function getCodiconForFile(filename: string, isDirectory: boolean, isExpanded: boolean): string {
  if (isDirectory) {
    return isExpanded ? 'codicon-folder-opened' : 'codicon-folder';
  }

  const name = filename.toLowerCase();

  // Exact filenames
  if (name === 'package.json') return 'codicon-package';
  if (name === 'package-lock.json' || name === 'bun.lock' || name === 'yarn.lock' || name === 'pnpm-lock.yaml') return 'codicon-lock';
  if (name === 'biome.json' || name === '.eslintrc' || name === '.eslintrc.js' || name === '.eslintrc.json') return 'codicon-settings-gear';
  if (name === 'tsconfig.json' || name === 'tsconfig.base.json' || name === 'jsconfig.json') return 'codicon-settings-gear';
  if (name === '.gitignore' || name === '.gitmodules' || name === '.gitattributes') return 'codicon-git-commit';
  if (name === 'readme.md' || name === 'readme.mdx') return 'codicon-book';
  if (name === 'dockerfile' || name === 'docker-compose.yml' || name === 'docker-compose.yaml') return 'codicon-server';
  if (name === 'makefile' || name === 'gnumakefile') return 'codicon-tools';
  if (name === '.env' || name === '.env.local' || name === '.env.example' || name === '.env.development' || name === '.env.production') return 'codicon-key';
  if (name === '.editorconfig') return 'codicon-settings';
  if (name === 'vite.config.ts' || name === 'vite.config.js') return 'codicon-zap';
  if (name === 'nest-cli.json') return 'codicon-settings-gear';

  // Extensions — TypeScript / JavaScript
  if (name.endsWith('.test.ts') || name.endsWith('.spec.ts') || name.endsWith('.test.tsx') || name.endsWith('.spec.tsx')) return 'codicon-beaker';
  if (name.endsWith('.test.js') || name.endsWith('.spec.js') || name.endsWith('.test.jsx') || name.endsWith('.spec.jsx')) return 'codicon-beaker';
  if (name.endsWith('.d.ts')) return 'codicon-symbol-interface';
  if (name.endsWith('.ts') || name.endsWith('.tsx') || name.endsWith('.mts') || name.endsWith('.cts')) return 'codicon-symbol-class';
  if (name.endsWith('.js') || name.endsWith('.jsx') || name.endsWith('.mjs') || name.endsWith('.cjs')) return 'codicon-symbol-class';

  // Extensions — Web
  if (name.endsWith('.json') || name.endsWith('.jsonc')) return 'codicon-json';
  if (name.endsWith('.md') || name.endsWith('.mdx')) return 'codicon-markdown';
  if (name.endsWith('.css') || name.endsWith('.scss') || name.endsWith('.sass') || name.endsWith('.less')) return 'codicon-paintcan';
  if (name.endsWith('.html') || name.endsWith('.htm')) return 'codicon-code';
  if (name.endsWith('.vue')) return 'codicon-symbol-class';
  if (name.endsWith('.svelte')) return 'codicon-symbol-class';
  if (name.endsWith('.graphql') || name.endsWith('.gql')) return 'codicon-symbol-keyword';

  // Extensions — Config / Data
  if (name.endsWith('.yaml') || name.endsWith('.yml')) return 'codicon-list-unordered';
  if (name.endsWith('.toml')) return 'codicon-list-unordered';
  if (name.endsWith('.xml')) return 'codicon-code';
  if (name.endsWith('.sql')) return 'codicon-database';
  if (name.endsWith('.prisma')) return 'codicon-database';

  // Extensions — Systems
  if (name.endsWith('.rs')) return 'codicon-symbol-method';
  if (name.endsWith('.go')) return 'codicon-symbol-method';
  if (name.endsWith('.py') || name.endsWith('.pyi')) return 'codicon-symbol-method';
  if (name.endsWith('.sh') || name.endsWith('.bash') || name.endsWith('.zsh') || name.endsWith('.fish')) return 'codicon-terminal';
  if (name.endsWith('.rb')) return 'codicon-symbol-method';
  if (name.endsWith('.java') || name.endsWith('.kt')) return 'codicon-symbol-method';
  if (name.endsWith('.c') || name.endsWith('.cpp') || name.endsWith('.h') || name.endsWith('.hpp')) return 'codicon-symbol-method';

  // Extensions — Media / Assets
  if (name.endsWith('.svg')) return 'codicon-file-media';
  if (name.endsWith('.png') || name.endsWith('.jpg') || name.endsWith('.jpeg') || name.endsWith('.gif') || name.endsWith('.webp') || name.endsWith('.ico'))
    return 'codicon-file-media';
  if (name.endsWith('.mp4') || name.endsWith('.webm') || name.endsWith('.mov')) return 'codicon-play';
  if (name.endsWith('.mp3') || name.endsWith('.wav') || name.endsWith('.ogg')) return 'codicon-unmute';
  if (name.endsWith('.pdf')) return 'codicon-file-pdf';
  if (name.endsWith('.woff') || name.endsWith('.woff2') || name.endsWith('.ttf') || name.endsWith('.otf')) return 'codicon-symbol-text';

  // Extensions — Archives
  if (name.endsWith('.zip') || name.endsWith('.tar') || name.endsWith('.gz') || name.endsWith('.bz2') || name.endsWith('.rar')) return 'codicon-archive';

  // Extensions — Certificates / Keys
  if (name.endsWith('.pem') || name.endsWith('.key') || name.endsWith('.crt') || name.endsWith('.cert')) return 'codicon-key';

  return 'codicon-file';
}
