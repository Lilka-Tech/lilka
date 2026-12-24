import type { HandoffPlaybookStep } from '@/shared/models/handoff.schema';

export interface BuiltinHandoffPlaybookSeed {
  readonly bundleId: string;
  readonly appName: string;
  readonly intentTitle: string;
  readonly keywords: readonly string[];
  readonly steps: readonly HandoffPlaybookStep[];
}

export const BUILTIN_HANDOFF_PLAYBOOKS: readonly BuiltinHandoffPlaybookSeed[] = [
  // Slack
  {
    bundleId: 'com.tinyspeck.slackmacgap',
    appName: 'Slack',
    intentTitle: 'Jump to channel or DM',
    keywords: ['channel', 'dm', 'switch', 'open', 'canal', 'mensagem', 'ir para'],
    steps: [
      { kind: 'press_key', key: 'k', modifiers: ['command'], note: 'Open Slack quick switcher' },
      { kind: 'type_text', textTemplate: '{{target}}', note: 'Type channel or user name' },
      { kind: 'press_key', key: 'return', note: 'Open selected conversation' },
    ],
  },
  {
    bundleId: 'com.tinyspeck.slackmacgap',
    appName: 'Slack',
    intentTitle: 'Search Slack messages',
    keywords: ['search', 'find', 'buscar', 'procurar', 'mensagens'],
    steps: [
      { kind: 'press_key', key: 'g', modifiers: ['command'], note: 'Focus Slack search bar' },
      { kind: 'type_text', textTemplate: '{{query}}', note: 'Type search terms' },
      { kind: 'press_key', key: 'return', note: 'Run search' },
    ],
  },
  // Linear
  {
    bundleId: 'com.linear',
    appName: 'Linear',
    intentTitle: 'Create new Linear issue',
    keywords: ['create', 'issue', 'ticket', 'task', 'criar', 'novo', 'tarefa'],
    steps: [
      { kind: 'press_key', key: 'c', note: 'Open Linear new issue composer' },
      { kind: 'type_text', textTemplate: '{{title}}', note: 'Enter issue title' },
    ],
  },
  {
    bundleId: 'com.linear',
    appName: 'Linear',
    intentTitle: 'Open Linear command menu',
    keywords: ['command', 'menu', 'search', 'jump', 'ir para', 'buscar'],
    steps: [
      { kind: 'press_key', key: 'k', modifiers: ['command'], note: 'Open Linear command menu' },
      { kind: 'type_text', textTemplate: '{{query}}', note: 'Filter command or issue' },
    ],
  },
  // Google Chrome
  {
    bundleId: 'com.google.Chrome',
    appName: 'Google Chrome',
    intentTitle: 'Open new browser tab and navigate',
    keywords: ['new tab', 'open url', 'navigate', 'aba', 'nova aba', 'abrir site'],
    steps: [
      { kind: 'press_key', key: 't', modifiers: ['command'], note: 'Open new Chrome tab' },
      { kind: 'type_text', textTemplate: '{{url}}', note: 'Type URL or search query' },
      { kind: 'press_key', key: 'return', note: 'Navigate' },
    ],
  },
  {
    bundleId: 'com.google.Chrome',
    appName: 'Google Chrome',
    intentTitle: 'Focus Chrome address bar',
    keywords: ['address bar', 'url', 'omnibox', 'endereco', 'link'],
    steps: [{ kind: 'press_key', key: 'l', modifiers: ['command'], note: 'Select Chrome address bar' }],
  },
  // Safari
  {
    bundleId: 'com.apple.Safari',
    appName: 'Safari',
    intentTitle: 'Open new Safari tab and navigate',
    keywords: ['new tab', 'open url', 'navigate', 'aba', 'nova aba', 'abrir site'],
    steps: [
      { kind: 'press_key', key: 't', modifiers: ['command'], note: 'Open new Safari tab' },
      { kind: 'type_text', textTemplate: '{{url}}', note: 'Type URL or search query' },
      { kind: 'press_key', key: 'return', note: 'Navigate' },
    ],
  },
  {
    bundleId: 'com.apple.Safari',
    appName: 'Safari',
    intentTitle: 'Focus Safari Smart Search field',
    keywords: ['address', 'search', 'url', 'endereco', 'buscar'],
    steps: [{ kind: 'press_key', key: 'l', modifiers: ['command'], note: 'Select Safari address bar' }],
  },
  // VS Code
  {
    bundleId: 'com.microsoft.VSCode',
    appName: 'Visual Studio Code',
    intentTitle: 'Open VS Code Command Palette',
    keywords: ['command palette', 'run command', 'paleta', 'comando'],
    steps: [
      { kind: 'press_key', key: 'p', modifiers: ['command', 'shift'], note: 'Open Command Palette' },
      { kind: 'type_text', textTemplate: '{{command}}', note: 'Filter command' },
    ],
  },
  {
    bundleId: 'com.microsoft.VSCode',
    appName: 'Visual Studio Code',
    intentTitle: 'Quick open file in VS Code',
    keywords: ['open file', 'quick open', 'arquivo', 'abrir arquivo'],
    steps: [
      { kind: 'press_key', key: 'p', modifiers: ['command'], note: 'Open Quick Open dialog' },
      { kind: 'type_text', textTemplate: '{{file}}', note: 'Type filename' },
      { kind: 'press_key', key: 'return', note: 'Open matched file' },
    ],
  },
  // Finder
  {
    bundleId: 'com.apple.finder',
    appName: 'Finder',
    intentTitle: 'Go to folder path in Finder',
    keywords: ['folder', 'path', 'directory', 'pasta', 'ir para pasta', 'caminho'],
    steps: [
      { kind: 'press_key', key: 'g', modifiers: ['command', 'shift'], note: 'Open Go to Folder sheet' },
      { kind: 'type_text', textTemplate: '{{path}}', note: 'Type folder path' },
      { kind: 'press_key', key: 'return', note: 'Open directory' },
    ],
  },
  {
    bundleId: 'com.apple.finder',
    appName: 'Finder',
    intentTitle: 'Search files in Finder',
    keywords: ['search', 'find file', 'buscar', 'procurar arquivo'],
    steps: [
      { kind: 'press_key', key: 'f', modifiers: ['command'], note: 'Focus Finder search field' },
      { kind: 'type_text', textTemplate: '{{query}}', note: 'Type search terms' },
    ],
  },
  // Figma
  {
    bundleId: 'com.figma.Desktop',
    appName: 'Figma',
    intentTitle: 'Open Figma Quick Actions',
    keywords: ['quick actions', 'plugin', 'command', 'acao rapida', 'buscar'],
    steps: [
      { kind: 'press_key', key: '/', modifiers: ['command'], note: 'Open Figma Quick Actions' },
      { kind: 'type_text', textTemplate: '{{query}}', note: 'Search action or plugin' },
    ],
  },
  {
    bundleId: 'com.figma.Desktop',
    appName: 'Figma',
    intentTitle: 'Zoom to fit canvas in Figma',
    keywords: ['zoom', 'fit', 'canvas', 'enquadrar', 'tela inteira'],
    steps: [{ kind: 'press_key', key: '1', modifiers: ['shift'], note: 'Zoom to fit all frames' }],
  },
  // Notion
  {
    bundleId: 'notion.id',
    appName: 'Notion',
    intentTitle: 'Quick find page in Notion',
    keywords: ['find', 'search', 'page', 'jump', 'buscar', 'pagina', 'abrir'],
    steps: [
      { kind: 'press_key', key: 'k', modifiers: ['command'], note: 'Open Notion Quick Find' },
      { kind: 'type_text', textTemplate: '{{query}}', note: 'Type page title' },
      { kind: 'press_key', key: 'return', note: 'Open selected page' },
    ],
  },
  {
    bundleId: 'notion.id',
    appName: 'Notion',
    intentTitle: 'Create new Notion page',
    keywords: ['new page', 'create', 'nova pagina', 'criar'],
    steps: [{ kind: 'press_key', key: 'n', modifiers: ['command'], note: 'Create a new Notion page' }],
  },
];
