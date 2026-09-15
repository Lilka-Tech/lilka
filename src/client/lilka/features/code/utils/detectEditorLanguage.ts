const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  // TypeScript / JavaScript
  // Monaco registra apenas os ids "typescript" e "javascript"; nao existe
  // "typescriptreact"/"javascriptreact" no Monaco (esses ids sao do LSP/VS Code).
  // Mapear .tsx/.jsx para os ids validos garante o syntax highlighting.
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',

  // Dados / config
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  properties: 'ini',
  env: 'ini',
  xml: 'xml',
  svg: 'xml',
  csv: 'plaintext',

  // Web
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  htm: 'html',
  vue: 'html',
  svelte: 'html',
  hbs: 'handlebars',
  handlebars: 'handlebars',

  // Docs
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'mdx',

  // Linguagens de sistema / compiladas
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  cs: 'csharp',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  scala: 'scala',
  sc: 'scala',
  go: 'go',
  rs: 'rust',
  swift: 'swift',
  dart: 'dart',
  m: 'objective-c',
  fs: 'fsharp',
  fsx: 'fsharp',
  vb: 'vb',
  pas: 'pascal',

  // Scripting
  py: 'python',
  pyw: 'python',
  rb: 'ruby',
  gemspec: 'ruby',
  php: 'php',
  pl: 'perl',
  pm: 'perl',
  lua: 'lua',
  r: 'r',
  jl: 'julia',
  ex: 'elixir',
  exs: 'elixir',
  clj: 'clojure',
  cljs: 'clojure',
  coffee: 'coffeescript',

  // Shell / infra
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  dockerfile: 'dockerfile',
  tf: 'hcl',
  tfvars: 'hcl',
  hcl: 'hcl',
  bicep: 'bicep',

  // Query / dados
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
  proto: 'protobuf',
  sol: 'sol',
};

export function detectEditorLanguage(path: string): string {
  const fileName = path.split('/').pop()?.toLowerCase() || '';

  // Arquivos sem extensao com nome bem conhecido.
  if (fileName === 'dockerfile') return 'dockerfile';
  if (fileName === 'makefile') return 'plaintext';

  const ext = fileName.includes('.') ? fileName.split('.').pop() || '' : '';
  return EXTENSION_LANGUAGE_MAP[ext] ?? 'plaintext';
}
