export type DefaultCommandDefinition = {
  name: string;
  description: string;
  inputTemplate: string;
};

const COMMIT_COMMAND_TEMPLATE = [
  'Prepare um commit Git para o repositório do projeto atual.',
  '',
  '## Objetivo',
  'Ler as alterações locais, entender a intenção das mudanças e criar um commit seguindo Conventional Commits.',
  '',
  '## Passos',
  '1. Inspecione o repositório com `git status`, `git diff` e `git diff --staged` (ou equivalente).',
  '2. Revise arquivos ou trechos específicos quando o diff não for suficiente para entender o contexto.',
  '3. Se houver mudanças não relacionadas misturadas, proponha commits separados ao usuário antes de continuar.',
  '4. Escreva a mensagem no formato Conventional Commits:',
  '   - `tipo(escopo opcional): descrição imperativa curta`',
  '   - corpo opcional explicando o porquê (não repita o diff linha a linha)',
  '   - footer opcional para breaking changes ou referências',
  '5. Tipos comuns: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `style`, `perf`, `ci`, `build`.',
  '6. Faça o commit apenas quando a mensagem estiver correta. Não faça push a menos que o usuário peça explicitamente.',
  '',
  '## Formato do commit',
  'Use HEREDOC para preservar a formatação:',
  '',
  '```',
  'git commit -m "$(cat <<\'EOF\'',
  'tipo(escopo): descrição',
  '',
  'corpo opcional',
  '',
  'EOF',
  ')"',
  '```',
  '',
  '## Restrições',
  '- Não inclua arquivos com segredos (.env, credenciais, chaves).',
  '- Não use `--no-verify`, `--amend` ou force push salvo pedido explícito do usuário.',
  '- Responda em português; a mensagem do commit pode seguir o idioma já usado no histórico do repositório.',
  '',
  '## Contexto adicional do usuário',
  '{{input}}',
].join('\n');

export const DEFAULT_COMMAND_DEFINITIONS: DefaultCommandDefinition[] = [
  {
    name: 'commit',
    description: 'Analisa as alterações locais e cria um commit no formato Conventional Commits.',
    inputTemplate: COMMIT_COMMAND_TEMPLATE,
  },
];

export function findDefaultCommandDefinition(name: string): DefaultCommandDefinition | undefined {
  const normalized = name.trim().toLowerCase();
  return DEFAULT_COMMAND_DEFINITIONS.find((definition) => definition.name.toLowerCase() === normalized);
}
