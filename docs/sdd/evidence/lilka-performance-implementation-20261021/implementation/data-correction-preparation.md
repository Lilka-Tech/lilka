# D01–D04 preparação após baseline, antes do gate H08

Nenhum `src` foi alterado por esta preparação. Baseline em `data-baseline-before.json`; coleta sob supervisor H01, SQLite em arquivo exclusivo, conteúdo F06 sintético, sem banco pessoal. Esta é evidência de integração de domínios, não substitui H05/H08 packaged.

Resultados antes da correção: D01 representativo 1.028 skills/8.056 arquivos/45.119.058 bytes →1.029 SELECTs; D02 projeto restrito retorna 514 skills corretas, mas faz os mesmos1.029 SELECTs. D03 reabertura small compara100arquivos em10diretórios. D04 tick noop de3scopes faz6reconciliações e18writes/transações. Tempos são observações únicas, sem SLA ou speedup assumido.

## D01

- Adicionar índice `skill_file_entity(skillId)` com migração aditiva idempotente no bootstrap de bancos existentes e declaração da entidade para DB novo; rodar plano de query no schema legado migrado e no novo.
- Trocar `hydrateFilesForMany` por consultas `IN` em lotes dentro do limite de parâmetros da conexão, particionando arquivos por skillId. Preservar skills sem arquivos, ordem dos skills, filtro de system files, `group`, nullable provenance e conteúdo completo para consumidores que precisam de pacote.
- Reutilizar a hidratação em findAll/findByIds/findByScope/findByOriginProjectId. Não trocar N+1 por join com multiplicação de linhas de conteúdo.
- Converter as reproduções de SCAN e de uma consulta por skill em asserts de SEARCH e número de consultas proporcional a lotes. Acrescentar lote acima do limite de bind, IDs duplicados/inexistentes, empty input e ON DELETE CASCADE.

## D02

- Não remover `files` indiscriminadamente da resposta legada: vários consumidores usam os pacotes para execução/bootstrap/export. Introduzir projeção de metadata própria e aplicar filtros originProjectId/global/readOnly no SQL antes da paginação/hidratação.
- Para QuerySkillsUseCase legado, preservar contrato full-package e empurrar scope para repositório. Para catálogo UI, usar/adaptar a consulta metadata existente `querySkillCatalogPage`, que já evita content, sem vender isso como correção de todos os callers.
- Cursor estável e filtro de validação precisam ser coordenados: invalid rows filtradas só após take podem produzir página vazia com nextCursor ou truncar resultados. Testar páginas inteiramente inválidas, scope vazio, includeGlobal e includeReadOnly, cursor no boundary e changes durante paginação.
- Gate: registros/bytes materializados de outros projetos ausentes e nenhum content SELECT no endpoint metadata; contexto completo permanece disponível no endpoint de detalhe/execução.

## D03

- Uma simples flag “bootstrap já executado” ou skip quando diretório existe não atende recuperação de pacote removido/corrompido. Preparar identidade/revisão/digest por pacote, materialização atômica e invalidação nas mutations/import/snapshot/clone/seed/storage-root.
- Fonte da verdade continua SQLite. Cache de manifest/stats deve detectar root alterado/arquivo ausente/metadata alterada e permitir verificação de integridade apropriada antes da execução. Evitar reler todos conteúdos globalmente só para recalcular revisão que poderia ser mantida no write.
- Não prometer detectar corrupção externa que preserve todos os metadados sem ler/hashes; definir auditoria de integridade e seu orçamento/frequência explicitamente. Não diminuir segurança de `assertSkillMemorySources` ao pular sync; invalidação de supporting sources é gate independente da revisão de bytes do pacote.
- Reabertura inalterada deve evitar leituras de conteúdo; mudanças, deleção, write interrompido e troca de storage-root convergem sem publicação parcial. Medir custo movido do boot para primeiro uso e recovery.

## D04

- Primeiro remover reconciliação duplicada: `NativeMemoryMigrationService.migrate()` já chama projection.reconcile quando ativado; worker não deve repetir. Preservar a forma do resultado e tratamento de conflitos.
- Checkpoint idêntico sem conflito/erro não precisa UPSERT; acknowledge somente outbox existente/revisão pertinente. `:scan` também precisa evitar write noop. Medir queries reais após cada alteração em fixture.
- Só reduzir frequência quando houver mecanismo de invalidação/sinalização para alterações próprias e externas, com reconciliação periódica de fallback e backoff em idle. Contabilizar varredura real e reads, não só contagem de chamadas ao método.
- Testes: ativado/inativo, conflitos, project gate off/on, duas chamadas tick concorrentes single-flight, mudança de Markdown, rename/delete, outbox crash e erros por scope isolados. Ticks sem mudança não escrevem; eventos perdidos convergem no fallback. Zero-noop-writes não autoriza perder recovery.

## Testes criados

`test/harness/desktop/scenarios/backend/data-regressions.test.ts`: seis testes sob root privado; um preserva semântica e cinco reproduzem os defeitos atuais. Os nomes/as asserts indicam baseline explicitamente; não são aceite verde de PERF corrigido. Setup/erro de runtime falham normalmente, sem `it.failing` que poderia ocultar falha de fixture. Ao implementar cada correção, inverter os respectivos asserts e manter as provas semânticas.

Última execução:6pass,0fail,12expect,675ms. Este pass significa mecanismo defeituoso reproduzido, não produto corrigido. Implementação e fechamento aguardam gate H08 do root.
