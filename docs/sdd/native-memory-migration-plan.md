# Plano de migração para memórias nativas da Lilka

Data: 2026-10-04. Estado: implementação nas fases 0–7 realizada em worktree isolado; validação e entrega registradas em [native-memory-validation.md](native-memory-validation.md).

Substituir o runtime ai-memory por persistência nativa em SQLite, tools exclusivas de memória e projeção em Markdown para compartilhar o Harness. A memória principal é injetada por configuração de usuário/projeto; a recuperação das demais memórias e a extração são definidas por hooks. Este documento registra o desenho e as tarefas de implementação. Não autoriza PR, merge, deploy ou remoção dos dados antigos.

## Decisões confirmadas

- SQLite é a fonte de verdade transacional. Arquivos são uma projeção portátil e uma entrada de importação validada.
- Memória de projeto é compartilhada entre as contas com acesso ao projeto. Memória de usuário é privada por conta, com identidade local estável para uso offline.
- A principal corresponde a `memory.md`; as demais memórias são arquivos Markdown em subpastas, sem uma taxonomia fixa obrigatória.
- Projeto usa `<workspace>/.agents/memory/`; Harness dedicado usa `<harnessRepositoryPath>/memory/`.
- A cópia pessoal fica sob `~/.lilka/memory/`, separada por identidade. O layout implementado é `memory/users/<principal>/`.
- Um toggle no usuário e outro no projeto controlam exclusivamente a injeção de suas memórias principais. Recuperação adicional fica nos hooks.
- Haverá hooks default de extração e tools nativas de memória.
- Os defaults USER/PROJECT serão ativados após cada resposta concluída para usuários e projetos novos e existentes, preservando hooks personalizados ou desativados.
- Edição externa é importada automaticamente quando não há conflito. Conflitos exigem resolução explícita.
- A cópia e a importação do projeto acompanham a opção Sincronizar Harness. SQLite funciona com a opção desligada.
- O layout deve mostrar as memórias do escopo correto, o destino efetivo dos arquivos e o estado da sincronização.

## Decisões de ativação

| ID | Decisão | Comportamento confirmado |
|---|---|---|
| D1 | Defaults de extração em instalações existentes | Ativar USER/PROJECT após respostas concluídas, preservando personalizações e desativações |
| D2 | Relação da projeção do projeto com Sincronizar Harness | Acompanhar a opção existente; SQLite continua funcional quando desligada |

Não há pergunta de produto pendente nesta rodada. Propostas técnicas deste documento são escolhas de implementação para validação nas respectivas tarefas, não novas decisões já confirmadas pelo usuário.

## Evidências do estado anterior à migração

- `memories/domain/services/memory-runtime-catalog.service.ts`: ai-memory 2.0.3 é um executável distribuído por plataforma; não é apenas uma dependência npm.
- `memory-runtime-install.service.ts` e `scoped-memory-mcp-gateway.service.ts`: download, instalação, processo MCP, isolamento, manutenção e ponte de importação/exportação.
- `memory-store-path.service.ts`: stores locais por usuário/projeto; destino portátil atual é `memories/`, com fallback em `.agents`.
- `HarnessLocationResolver` e `PortableRootResolver` conhecem o Harness dedicado, mas os consumidores examinados de memória não preenchem `portableRoot`; o caminho de memória não pode continuar resolvido independentemente.
- `hook-lifecycle-action.executor.ts`: a ação de extração já enfileira uma reação persistida após um turno de conversa.
- `HistoryCurationService` e `HistoryLilkaSourceService`: curadoria com fonte vinculada ao run e destino fixado; a curadoria ainda exige ai-memory instalado.
- `LegacyHookStateMigrationSeed`: defaults de recuperação de USER/PROJECT, sem defaults equivalentes de extração.
- `MemoryContextService`: briefing e busca via ai-memory. O novo fluxo da principal deve substituir esse comportamento, não o reproduzir implicitamente.
- `ProjectEntity.injectMemoryContext` e `AgentEntity.injectUserMemory/injectProjectMemory`: controles existentes precisam de migração para evitar autoridades concorrentes.
- `MemoryScopePanel`: interface apresenta runtime, processo, instalação, dataDir e briefing; deve passar a apresentar dados nativos e projeção.
- Manifest portátil já possui identidades, digests, gerações e tombstones. Reutilizar suas garantias para memória de projeto, verificando cobertura real antes de integrar.
- SDDs de portabilidade existentes mantêm decisões baseadas em ai-memory. A fase de documentação deve reconciliá-las com este desenho.

Evidência: inspeção do checkout `feature/action-surface`, inclusive alterações locais existentes. Não houve execução do runtime ou dos testes nesta avaliação.

## Contrato técnico proposto

### Identidade e dados

Criar registros de memória com identidade estável, escopo, vínculo de proprietário, caminho relativo, título, corpo Markdown, versão de formato, revisão local, digest, datas e estado de exclusão. A principal possui caminho reservado `memory.md` e unicidade por escopo. Caminho não é identidade: renomear preserva o ID.

A principal não pode ser movida para uma subpasta por uma operação genérica. Editar ou esvaziar seu conteúdo não altera o toggle; leitura de um escopo vazio não cria registros apenas para produzir contexto. Recriação após exclusão deve respeitar a geração/tombstone anterior.

USER pertence ao principal autenticado ou à identidade offline existente. PROJECT pertence ao projeto, com autorização de acesso e identidade portátil do Harness; autoria de uma conta não transforma a memória compartilhada em memória privada. Não exportar identificadores privados de conta nem referências locais de auditoria que o receptor não pode resolver. Proveniência local completa permanece no banco; o formato portátil contém apenas a proveniência adequada ao compartilhamento.

Proposta de caminhos pessoais: `~/.lilka/memory/users/<principal>/memory.md` e `~/.lilka/memory/users/<principal>/<categoria>/<arquivo>.md`. Respeitar o diretório de dados configurado da instalação. Evitar uma cópia global da principal que possa conter dados da última conta conectada.

Criar estado de sincronização por destino e registro, com base compartilhada, digest, checkpoint, conflito e erro. Gravar memória, auditoria pertinente e pendência de projeção na mesma transação. A revisão local do SQLite não é um relógio global entre instalações: reconciliar por identidade, geração, digest e base comum.

### Projeção e importação

Após commit no SQLite, um worker processa a pendência, escreve atomicamente o arquivo e confirma a revisão projetada. Em falha, a memória continua disponível no banco e a interface mostra a cópia pendente. Nunca anunciar sincronização concluída antes da confirmação em disco.

Com Sincronizar Harness desligado, não importar nem projetar memórias de projeto, não apagar arquivos e não criar um destino alternativo. Mostrar sincronização desativada em vez de falha. Ao reativar, reconciliar banco e disco antes de escoar a fila, preservando alterações feitas dos dois lados. A cópia pessoal permanece local e independente dessa opção de projeto.

Importar ao adotar/abrir o Harness, após alterações externas e no retorno à sincronização, conforme D2. Watcher é um sinal; varredura/reconciliação cobre eventos perdidos e reinícios. Comparar banco, arquivo e checkpoint: uma mudança de um lado é aplicada; mudanças iguais convergem; mudanças divergentes geram conflito. Impedir ciclos causados pela própria projeção e sobrescrita de arquivo alterado entre inspeção e publicação.

Registrar exclusões para impedir ressurgimento em outro clone. Não interpretar pasta ausente, leitura parcial ou acesso indisponível como remoção de todas as memórias. Preservar arquivos desconhecidos. Integrar snapshot/bundle/importação de Harness para que memória acompanhe o compartilhamento existente.

Validar formato, tamanho, UTF-8, paths relativos, colisões de caixa, links simbólicos e contenção. Importar Markdown como dados, sem executar instruções encontradas nos arquivos. Projetos com a mesma identidade portátil mas destinos diferentes precisam de vínculo explícito e testes de isolamento.

### Tools e leitura

Proposta de tools: `memory_list`, `memory_read`, `memory_search`, `memory_create`, `memory_update`, `memory_move` e `memory_delete`. Leitura e escrita têm permissões distintas. Exclusão segue autorização específica; não ampliar a permissão da curadoria automaticamente.

O servidor resolve conta, projeto e destino a partir do contexto autenticado e do run/task capturado. A tool pode selecionar somente escopos permitidos nesse contexto. Escritas exigem revisão esperada e chave de idempotência quando derivadas de uma execução. Respostas distinguem persistência concluída de projeção pendente.

Busca textual local é a proposta inicial para `memory_search`, com paginação e limites. Ela só fornece resultados quando uma tool/hook a solicita. Não introduzir busca semântica, briefing ou recuperação automática no fluxo da principal.

Montagem de contexto lê a principal diretamente do SQLite quando o toggle do respectivo escopo está ativo. Ausência de memória é um estado vazio normal; falha de leitura é sinalizada. Manter ordem estável e orçamento explícito, sem truncamento silencioso. Memórias adicionais entram somente pelas ações configuradas nos hooks.

### Hooks e configurações

Reaproveitar `agent_message_after`, reação persistida, fonte vinculada ao run, curadoria por agência e seleção USER/PROJECT. O hook default deve processar apenas a resposta concluída e persistida; impedir recursão de extração em tarefas de curadoria, subagentes ou reprodução de eventos.

Extrair conteúdo útil, sem obrigar uma escrita por resposta. Atualizar/superseder em vez de duplicar; decidir entre principal e memória específica com as tools. Preservar auditoria, proveniência, reavaliação e esquecimento existentes ao trocar de backend.

Criar defaults conforme D1, versionados e idempotentes. Preservar ações, ordem e hooks desativados pelo usuário. Configuração ausente de modelo/agência aparece como pendência, sem executar em outro provedor silenciosamente. O toggle de injeção não controla extração, projeção nem importação.

Retirar defaults automáticos de recuperação da principal quando a leitura direta estiver ativa. Inventariar personalizações de hooks e flags por agente antes da migração: remover a autoridade desses flags do fluxo principal, mas não perder desativações antigas sem uma regra explícita. Configurações contraditórias devem aparecer na prévia da migração para resolução.

## Fases e tasks

Cada task inclui implementação e validação do comportamento. Não avançar um gate com base apenas em código compilado ou mock de comportamento. Nomes de entidades/services e agrupamento de commits podem mudar durante o refinamento sem alterar os contratos acima.

| Fase | Task | Entrega | Dependência |
|---|---|---|---|
| 0 Definição | M0.1 | Formalizar D1/D2 já confirmadas, codec Markdown e regras de ownership | Este plano |
| 0 Definição | M0.2 | Inventariar consumidores, stores legados, hooks/flags e contrato de compartilhamento | M0.1 |
| 1 Banco | M1.1 | Schema/migration SQLite para memórias, principal única, revisão e exclusão | M0.2 |
| 1 Banco | M1.2 | Repositório e casos de uso com isolamento, autorização, revisão e idempotência | M1.1 |
| 1 Banco | M1.3 | Busca textual/paginação e outbox transacional de projeção | M1.2 |
| 2 Arquivos | M2.1 | Resolver único dos destinos e codec Markdown versionado | M1.2 |
| 2 Arquivos | M2.2 | Worker de projeção atômica, confirmação e recuperação de pendências | M1.3, M2.1, D2 |
| 2 Arquivos | M2.3 | Importação/reconciliação, renomeação, exclusões e resolução de conflitos | M2.2 |
| 2 Arquivos | M2.4 | Integrar manifesto, adoção, snapshots/bundles e troca de raiz/worktree | M2.3 |
| 3 Tools e contexto | M3.1 | Tools nativas e adaptação das escritas/leitura de curadoria | M1.2, M1.3 |
| 3 Tools e contexto | M3.2 | Toggles USER/PROJECT e leitura direta da principal no contexto | M3.1 |
| 3 Tools e contexto | M3.3 | Recuperação adicional por hooks e retirada dos defaults antigos da principal | M3.2 |
| 3 Tools e contexto | M3.4 | Adaptar propostas de melhoria, reavaliação, exclusão e auditoria | M3.1 |
| 4 Extração | M4.1 | Adaptar agência, prompts e policies ao backend nativo | M3.1, M3.4 |
| 4 Extração | M4.2 | Defaults USER/PROJECT em bootstrap/criação/migração conforme D1 | M4.1, D1 |
| 4 Extração | M4.3 | Validar disparo único, retry/reinício, conta capturada e ausência de recursão | M4.2 |
| 5 Layout | M5.1 | Navegação por escopo, principal e árvore das outras memórias | M3.1 |
| 5 Layout | M5.2 | Editor/CRUD, conflitos, status de projeção e caminho efetivo | M2.3, M5.1 |
| 5 Layout | M5.3 | Toggles em usuário/projeto e retirada dos controles/runtime antigos | M3.2, M5.2 |
| 6 Migração | M6.1 | Prévia de dados/configurações, backup e mapa de identidades/caminhos | M2.4, M3.4, M4.3, M5.3 |
| 6 Migração | M6.2 | Importar ai-memory/Markdown legado para SQLite de forma retomável | M6.1 |
| 6 Migração | M6.3 | Gerar projeções, verificar conteúdo e realizar corte para backend nativo | M6.2 |
| 7 Retirada | M7.1 | Remover runtime, instalador, MCP, ponte e APIs ativas do ai-memory | Gate da fase 6 |
| 7 Retirada | M7.2 | Reconciliar SDDs, prompts, skills, traduções e testes | M7.1 |
| 7 Retirada | M7.3 | Validação integrada e entrega em feature branch com commit/push | M7.2 |

Gate da fase 1: principal única, isolamento entre contas/projetos, atualização concorrente rejeitada e outbox na mesma transação.

Gate da fase 2: criar/editar/mover/excluir no banco e nos arquivos; reinício após falha recupera pendências; edição externa sem conflito importa; conflito não sobrescreve; clone novo preserva identidades e exclusões. Destinos embedded, dedicado e pessoal demonstrados. Desativar sincronização pausa os dois sentidos sem apagar; reativar reconcilia antes de publicar.

Gate da fase 3: principal entra somente pelo toggle; recuperação adicional ocorre somente pelo hook/tool; agentes internos e ACP recebem o mesmo contrato; nenhuma leitura/escrita ativa desses consumidores depende do ai-memory.

Gate da fase 4: conversa real concluída dispara a extração; curadoria escreve e readback confirma; replay/reinício não duplica; hooks desativados/personalizados continuam respeitados; troca de conta não redireciona uma reação para o usuário errado.

Gate da fase 5: fluxo real de USER/PROJECT, edição e conflito na UI; conta e projeto ativos corretos; caminho dedicado correto; ausência de dados vazios confundidos com falha; arquivos pendentes não aparecem como sincronizados.

Gate da fase 6: conteúdo e metadados reconciliados entre store e cópia legados; sem perda silenciosa; migração repetida/retomada não duplica; principais construídas/revisadas sem juntar toda a wiki indiscriminadamente; configurações preservadas ou conflitos apresentados. Não manter dois backends ativos de escrita para o mesmo escopo.

Gate final: extração → SQLite → projeção → importação em outra instalação → visualização e recuperação no escopo correto. Typecheck, build e suítes pertinentes executados; gates indisponíveis são reportados com causa. CI só é declarada após execução observada; PR, merge e deploy não fazem parte desta entrega.

## Migração e reversibilidade

O migrador deve enumerar o store local ativo, cópias `memories/`, raízes legadas de projeto e eventuais dados de compatibilidade, sem assumir que uma cópia portátil está atualizada. Comparar antes de escolher a versão importada. Preservar conflitos para revisão e contabilizar importados, ignorados e pendentes por escopo.

As fases 1 a 5 implementam e validam o backend novo em ambientes isolados; a ativação real ocorre pelo corte da fase 6. Persistir o estado da migração por escopo. Antes do corte, somente o backend legado escreve no escopo; após o corte, somente o nativo. A falha do nativo não autoriza fallback de escrita para o ai-memory.

Backups, relatórios de mapeamento e checkpoints são locais, fora do Harness compartilhado. Não copiar SQLite, índices, Git interno do provider ou evidências privadas para o destino portátil. Memórias de projeto já compartilhadas não devem ser privatizadas pelo autor da importação.

Rollback antes do corte mantém o backend antigo como único writer. Após novas escritas nativas, não religar ai-memory com dados antigos: restaurar de checkpoint consistente ou executar uma conversão explícita que preserve as escritas novas. Binários/stores antigos só podem ser apagados por uma etapa de limpeza definida e autorizada após a verificação; retirada da dependência ativa não implica apagar o acervo.

## Limites e pontos para validar durante a implementação

- Este plano cobre conversas/hooks executados pela Lilka, incluindo ACP sob seu controle. Hooks de sessões CLI iniciadas fora da Lilka exigem escopo adicional.
- Mantém isolamento offline/conta atual. Sincronização de memórias pessoais entre dispositivos ou publicação em nuvem não foi solicitada; conferir compatibilidade dos snapshots existentes sem criar upload novo.
- Não adicionar indexação semântica nem agendar recuperação automática por padrão. Busca textual inicial deve ser substituível sem mudar a fonte de verdade.
- Reutilizar infraestrutura de Harness e SQLite onde as garantias forem verificadas; não presumir que o reconciliador genérico já trata todo o domínio de memórias.
- O checkout possui alterações de outras frentes. A implementação deve estabelecer sua branch/worktree e incluir apenas os arquivos/hunks da migração.
- As fases são gates de entrega, não estimativas de prazo. A implementação foi autorizada posteriormente pelo usuário, com subagentes e revisão cruzada. Não executar a migração do acervo real apenas para validar testes locais.
