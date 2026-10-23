<!-- lilka-memory-v1 {"id":"8fa3da5b-2589-4765-85f3-6d91888791e8","title":"Lilka — memory.md","deleted":false,"createdAt":"2026-10-18T04:40:17.427Z"} -->
# Lilka

Lilka — aplicativo desktop e plataforma de orquestração de agentes.

Workspace contém Bun, TypeScript, Electron e backend NestJS. Consulte package.json e docs/DEVELOPMENT.md. Uso diário: /Applications/Lilka.app e ~/.lilka. Desenvolvimento: bun run start:dev e ~/.lilka-dev. Preserve essa separação. Skills e lilkagent são provisionados por projeto; não conceda referências globais de skill a agentes de projeto. Valide o caminho real no aplicativo além dos testes de unidade.

Workspace: `/Users/caleul/Documents/Work/Projects/lilka`.

Use exclusivamente o MCP Access Broker para serviços externos e leia a skill access-broker deste projeto. Mostre o texto e obtenha aprovação antes de publicar mensagens ou comentários para terceiros.

Memória inicial preparada em 18/10/2026; não representa estado atual de tickets, deploys ou tarefas. Consulte `context/workflow.md` para forma de trabalho e `context/sources.md` para origem/limites.


## Skills, regras e agentes importados
Consulte `context/imported-resources.md` para as skills e os recursos migrados para este projeto. Leia as regras globais e o AGENTS.md atual do workspace antes de trabalhar; selecione apenas as skills aplicáveis. Materiais de cliente ficam no projeto correspondente. Scripts/hooks não foram ativados.


### Localização dos pacotes
As skills migradas ativas foram concedidas ao agente deste projeto. Se uma busca de catálogo não encontrar o nome, consulte o índice com memory_read em `context/imported-resources.md` e use o UUID correto ou leia o SKILL.md pelo sistema de arquivos. A pasta dos pacotes locais é `/Users/caleul/Documents/Work/Projects/lilka/.agents/skills/`.


Catálogo Lilka: use search_tools para descobrir os schemas. O read_skill do Lilka exige `ref` (UUID da skill) e `path` (por exemplo SKILL.md): execute_tool({name:"read_skill",args:{ref:"UUID",path:"SKILL.md"}}). Não use os campos skill/file. A ferramenta nativa skill de OpenCode consulta outra biblioteca; sua ausência ali não significa que uma skill Lilka não exista. Para localizar a ref, use search_skills com query ou o índice do projeto.
