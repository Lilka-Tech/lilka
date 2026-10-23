# Startup V36: três provas locais reais

Fonte: `3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96`. Root executou as campanhas; esta revisão apenas leu e arquivou resultados. Os arquivos originais, inclusive negativos anteriores, permanecem em /tmp. archive-manifest.json registra SHA e bytes de cada cópia.

- Relocation: dois ambientes privados e LILKA_DATA_DIR diferentes; backup SQLite com processos encerrados; somente localFolderPath dos projetos transformado de forma explícita, incluindo HOME→HOME. Skills e arquivos preservaram hashes, pacote exato e origem intacta. Cleanup A9/0 e B22/0.
- Mutação pública: estágio identificado pelos bytes exatos de SKILL.md/manifest, SIGSTOP com254 de513 arquivos, SIGKILL real e RPC rejeitado. Bootstrap normal recuperou os bytes canônicos; segundo boot idempotente. Não é interrupção do bootstrap. Cleanup20/0.
- Bootstrap literal: estágio real identificado, SIGSTOP com373 de512 arquivos e SIGKILL; launch falhou com sinal preservado. Recovery único guardado permitiu boot normal e segundo boot idempotente. Cleanup26/0.

Todos os quatro packaged reports têm qualidade aprovada, cleanup confirmado com remaining0 e attachmentDisposals settled sem pendências. As quatro raízes foram removidas apenas após confirmação de ownership encerrado. As três campanhas registraram zero estágios remanescentes após recovery e segundo boot; isso é inventário lógico observado, não prova universal de ausência de vazamento físico. Contagens SQL de geração/model call/ACP invocation foram zero; não havia fixture de provider configurada, sem alegar interceptação universal de rede.

Escopo: macOS privado com outer Seatbelt e fonte explícita; não aprova sandbox Chromium normal, TCC, GPU/energia, Windows/Linux nativo ou estatística de produção. Outras campanhas/CI/soaks/R02 finais continuam separadas.
