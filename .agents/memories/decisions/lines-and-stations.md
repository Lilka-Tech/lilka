<!-- lilka-memory-v1 {"id":"a6b6de01-d625-418e-8c43-459dc3a4f347","title":"lines-and-stations.md","deleted":false,"createdAt":"2026-12-16T03:52:39.825Z"} -->
# Decisão Arquitetural · Lines & Stations

## Motivação
Abandonamos o rótulo *Agency/Steps* porque induzia a ideia de chat em grupo de bots ou fluxo mecânico estilo n8n. Uma **Line** representa uma linha de produção orientada à qualidade:
- Cada **Station** isola responsabilidades, permissões e viés (quem implementa não revisa nem aprova).
- Transições ocorrem exclusivamente via `send_task` respeitando os destinos declarados em `next` no `.agents/lines/{slug}/line.md`.
- Execuções paralelas correm em tracks independentes antes de convergir na próxima station; quality gates podem delegar para uma **Sub-Line** dedicada.
