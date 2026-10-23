# Evidências duráveis V36

65 relatórios reais de execução, com cópia e SHA256 de441 arquivos conferidos em `archive-sha256.json`. O inventário aponta para os arquivos deste repositório e deve ser lido a partir de sua raiz. Campos internos dos relatórios conservam os paths originais dos ambientes privados, que não são autorização para recriá-los ou reutilizar dados pessoais.

`audit-archived-result.json`:634 verificações,79 fontes,0erros. `current-input-attestation.json`: os199 testes registrados,2.147 arquivos de suporte e a fonte atual coincidem com o CI final. O auditor desta pasta usa o analisador versionado em `../final-provenance-v36`; a interpretação foreground é explícita e não concede aceite de idle/leak/plataforma.

Os inputs e resultados brutos não foram reescritos para fabricar aprovação. Falhas de campanhas/harness anteriores estão nas pastas históricas da implementação. Os derivados originais de análise estrita permanecem em `analysis/`; a interpretação de coleta foreground e os negativos do auditor estão em `../final-provenance-v36/`.

Execute somente leitura a partir da raiz:

```sh
python3 docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/audit-archived-v36.py --inventory docs/sdd/evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/inventory.json --output /tmp/lilka-audit-new-output.json
```

Escolha um output inexistente. PASS aqui significa proveniência/consistência da execução local, não aprovação global de performance. O relatório principal explica os aumentos de latência, snapshots com owners ativos e gates nativos pendentes.
