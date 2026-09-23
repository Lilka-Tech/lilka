# Hooks e configuração da engine System 1

## Decisões aplicadas

- **Decidido:** AD-023 mantém Hooks em Usuário, Projeto e Agent; substituições resolvem Agent → Projeto → Usuário, enquanto composições executam Usuário → Projeto → Agent. Uma substituição desativada encerra apenas a cadeia de substituição.
- **Decidido:** AD-026 mantém o grafo de decisão versionado dentro do Agent. O módulo de configuração da engine é uma interface para esse campo, não uma segunda entidade.
- **Decidido:** AD-027 exibe o fluxo de decisões só para modelos System 1 (`choice`).
- **Decidido:** a simulação de Hooks inclui o rascunho e não executa ações nem persiste dados.
- **Hipótese:** o pacote de Agent do marketplace poderá incluir `decisionGraph`; o importador preserva esse campo quando fornecido. O formato de publicação do marketplace precisa de validação de ponta a ponta separada.

## Requisitos

- **HOOK-UX-01:** Quando uma pessoa abrir Hooks em qualquer escopo, a interface deverá mostrar cada limite de ciclo de vida e suas fases com descrições do momento de execução.
- **HOOK-UX-02:** Quando escolher “Substituir” ou “Compor”, a interface deverá explicar quais regras herdadas são afetadas e a ordem de resolução.
- **HOOK-UX-03:** Quando simular uma regra antes de salvar, o servidor deverá avaliar o rascunho junto das regras persistidas, sem executar ações ou gravar o rascunho.
- **HOOK-UX-04:** Quando editar uma regra existente, a simulação deverá substituir sua versão persistida em memória para não contá-la duas vezes.
- **SYS1-UX-01:** Quando criar um Agent com modelo `choice`, o Agent deverá receber o fluxo padrão versionado e exibi-lo depois de reabrir a seção Corre.
- **SYS1-PORT-01:** Quando exportar/importar um snapshot de projeto, o grafo de decisão do Agent deverá acompanhar o Agent sem referências a IDs locais de modelo.
- **SYS1-PORT-02:** Quando um pacote de marketplace trouxer um grafo de decisão válido, a instalação deverá preservá-lo no Agent.

## Limites

- A simulação descreve seleção e condições; a execução real continua no histórico de traces.
- Tools autorizadas continuam em Capacidades; o grafo apenas as escolhe e controla o loop.
