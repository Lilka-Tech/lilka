# Achados — Word, PowerPoint e Excel

Escopo: fixtures sintéticas OOXML válidas em `/tmp/lilka-desktop-qa-20261017-a/office-fixtures`; testes locais das tools, conversores e helpers. A cobertura de UI e de agente real fica registrada separadamente. Nenhum arquivo pessoal foi usado.

## OFFICE-01 — P1 — Edição pontual de Excel destruía fórmulas e mesclas — corrigido no código

`spreadsheet_set_cells` lia a planilha como valores exibidos (`raw:false`) e reconstruía todas as abas por `aoa_to_sheet`. Uma alteração em B2 de 3 para 4 transformou D2 de fórmula `B2*C2` em texto `42.00`, removeu a mescla A6:B6 e perdeu a estrutura original. A descrição afirmava que a edição não reescrevia o arquivo.

A mesma perda foi reproduzida no helper de salvamento da UI. O teste de regressão falhou antes da correção porque a fórmula desaparecia.

Correção: a tool edita o workbook original, preserva fórmulas não alteradas, mesclas, formatos numéricos e outras abas. Valida todo o lote antes de gravar; rejeita coordenadas negativas, fracionárias ou além do limite do Excel. Solicita recálculo no OOXML. A UI compara as células editadas com o conteúdo original e altera somente diferenças. A descrição e o retorno da tool e o aviso da UI explicitam os limites.

Validação local: 22 testes passaram, 74 assertions, cinco arquivos; `bunx tsc --noEmit` e `git diff --check` passaram. Os dois testes novos da tool falharam antes da correção; o teste novo do helper da UI também falhou antes e passou depois. Evidências em `output/desktop-real-ux-audit-20261017/office/` e `/tmp/lilka-office-regression-{before,after}.log`.

Limites: SheetJS CE não avalia fórmulas. O resultado cacheado 42 continua presente até recálculo por um aplicativo compatível; a auditoria não declarou 56 calculado pelo Lilka. A preservação de estilos complexos, macros, gráficos, pivôs, dimensões e todos os recursos de Excel não está garantida. O helper da UI preserva fórmulas e avisa sobre caches, mas não faz recálculo. Reteste da aplicação instalada e do agente real deve ser acrescentado pelo executor da UI.

## OFFICE-02 — P2 — Leitura de PowerPoint ignora a ordem efetiva dos slides

O leitor ordena `ppt/slides/slideN.xml` pelo número do arquivo e ignora a sequência de `p:sldIdLst`/relationships no `ppt/presentation.xml`. A fixture `qa-reordered.pptx` inverte a ordem efetiva dos dois slides sem renomear os arquivos. O leitor continua apresentando “Auditoria Office” antes de “Revisão São Paulo”, embora a ordem da apresentação seja a inversa.

Impacto: resumos, referências “slide 1” e reescrita pela IA podem usar uma sequência errada para apresentações reordenadas. Não corrigido neste bloco: não impediu os testes básicos. Evidência: `office/edge-results.json` e `office/edge-check.ts`.

## OFFICE-03 — P2 — Imagens importadas de Word apontam para arquivos temporários removidos

O conversor DOCX executa Pandoc com `--extract-media .` em diretório temporário e remove esse diretório no `finally`. A fixture `qa-image.docx` retorna `<img src="./media/rId10.png" ...>`, mas nenhum asset correspondente acompanha a resposta e o diretório de extração é apagado. O texto foi convertido; a referência à imagem não é utilizável como documento autossuficiente.

Impacto: editar e salvar um DOCX com imagem a partir desse Markdown pode perder a mídia ou falhar na conversão. Não foi testada preservação de imagem na UI; a falha do contrato de importação foi verificada localmente e no código. Não corrigido. Evidência: `office/edge-results.json`.

## OFFICE-04 — Limites de fidelidade e transparência da edição de Office

Word e PowerPoint são editados como Markdown e regenerados por Pandoc. Essa operação não equivale a editar o pacote OOXML original. Templates, layouts, anotações, animações, mídia, gráficos e estilos complexos não foram comprovados como preservados. O leitor de PPTX extrai apenas texto dos parágrafos de slide; não lê notas do apresentador nem estrutura semântica completa.

A conversão de PPTX com erro oferece um outline inicial editável. Há aviso de importação, mas salvar esse fallback substitui o arquivo. Deve haver proteção clara antes de sobrescrever um documento cujo conteúdo não pôde ser importado.

`bookTypeForExtension` usa XLSX para `.xls`/`.xlsm`; a compatibilidade de preservação desses formatos permanece pendente. Não extrapolar o teste de `.xlsx` para macros ou formatos legados.

## OFFICE-05 — Limite de visualização da tool de planilha

`spreadsheet_read` retorna no máximo 1.000 linhas por aba e informa `totalRows`, mas não oferece offset/paginação. A fixture com 1.001 linhas confirmou retorno de 1.000 e total 1.001. O agente não consegue obter linhas posteriores por essa tool sem outro recurso. O limite protege contexto, porém requer paginação ou intervalo explícito para análise completa.

## OFFICE-06 — P2 — Word mantém preview anterior após salvar edição

Na UI real, o executor principal abriu a cópia Word, acrescentou `QA_WORD_UI_EDIT_20261017`, salvou e confirmou o marcador no XML DOCX gravado, com a tabela ainda presente. Ao voltar a Read, o preview continuou sem o marcador em snapshots posteriores. O arquivo foi salvo, mas a renderização não refletiu a versão persistida. Reload e reabertura estão sendo verificados pelo executor principal como alternativa. Não confundir “Save desabilitado” com preview atualizado.


## Decisão de produto — substituir o suporte Office nativo

Registrado a pedido do usuário em 17/10/2026. A funcionalidade de pacote Office será atualizada para deixar de existir nativamente no Lilka. A abertura e o trabalho com documentos Word, apresentações PowerPoint e planilhas Excel deverão ocorrer obrigatoriamente pelo navegador embutido, usando recursos da Google, Microsoft ou uma solução web compatível com LibreOffice, quando disponível.

A futura implementação deverá retirar os visualizadores, editores, conversores e tools Office nativos, direcionando o fluxo para esses recursos externos no navegador embutido. Os achados e correções acima permanecem como histórico da auditoria; não representam uma decisão de manter a implementação nativa.

Esta seção registra a decisão, sem executar a remoção ou configurar integrações. A escolha dos serviços e o fluxo de abertura dos arquivos ainda precisam ser definidos. LibreOffice instalado localmente, por si só, não oferece uma interface no navegador; essa opção depende de uma solução web compatível.


## Estado de escopo após orientação do usuário

Frente Office interrompida por decisão de produto: futuro acesso via navegador/Drive/Microsoft 365 Online, em substituição ao nativo. Resultados anteriores não equivalem a aprovação do suporte Office completo. Novos testes/correções nativos ficam adiados.

Observação UI adicional antes da interrupção: ao editar apenas `Q` em Resumo!A2 da cópia QA, a aba ativa voltou para Dados e o foco passou para Dados!A2. Causa em fonte: efeito dependente de sheets reseta activeSheet após cada edição. Uma tentativa de correção ainda sem reteste instalado foi retirada; este defeito permanece aberto. A alteração de rascunho não foi salva no arquivo.
