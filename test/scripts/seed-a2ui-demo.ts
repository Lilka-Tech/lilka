import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
/**
 * Seeds a persisted agent chat with a ready-made A2UI v0.9 example (for local dev review).
 * Run while `bun run start:dev` is up (uses the same DB as the Lilka server).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { AppModule } from '@/server/lilka/app.module';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';

const CATALOG_ID = 'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json';
const SURFACE_ID = 'lilka-a2ui-demo';
const DEMO_TITLE = 'Demo A2UI (Lilka)';

function demoStreamParts(): StoredStreamPart[] {
  const messages = [
    {
      version: 'v0.9',
      createSurface: { surfaceId: SURFACE_ID, catalogId: CATALOG_ID },
    },
    {
      version: 'v0.9',
      updateComponents: {
        surfaceId: SURFACE_ID,
        components: [
          { id: 'root', component: 'Card', child: 'main-column' },
          { id: 'main-column', component: 'Column', children: ['title', 'body', 'hint'] },
          { id: 'title', component: 'Text', text: { path: '/title' }, variant: 'h3' },
          { id: 'body', component: 'Text', text: { path: '/body' } },
          { id: 'hint', component: 'Text', text: { path: '/hint' }, variant: 'caption' },
        ],
      },
    },
    {
      version: 'v0.9',
      updateDataModel: {
        surfaceId: SURFACE_ID,
        path: '/',
        value: {
          title: 'Demonstração A2UI — Lilka',
          body: 'Esta superfície foi persistida em streamParts e renderizada com @a2ui/react (protocolo v0.9).',
          hint: 'Em novas respostas, o agente pode emitir blocos ```a2ui-jsonl com superfícies interativas (A2UI v0.9).',
        },
      },
    },
  ] as Record<string, unknown>[];

  return [
    { type: 'text-delta', text: 'Segue um cartão interativo gerado via **A2UI** (Markdown + superfície abaixo):\n\n' },
    ...messages.map((message, index) => ({ type: 'a2ui-message', message, lineIndex: index + 1 })),
  ];
}

async function main() {
  const app = await CreateNestAppHelper.create(AppModule);
  await app.init();

  const projects = app.get(ProjectRepository);
  const agents = app.get(AgentRepository);
  const conversations = app.get(ConversationRepository);
  const messages = app.get(MessagesRepository);

  const projectList = await projects.findAll();
  const project = projectList[0];
  if (!project) throw new Error('Nenhum projeto local encontrado. Rode db:bootstrap primeiro.');

  const agentList = await agents.findAllAgents();
  const agent = agentList.find((a) => a.name.includes('Assistente')) ?? agentList[0];
  if (!agent) throw new Error('Nenhum agente encontrado.');

  const existing = (await conversations.findAllByProjectId(project.id as UUID)).find((c) => c.title === DEMO_TITLE);
  const conversation =
    existing ??
    (await conversations.createConversation({
      title: DEMO_TITLE,
      kind: ConversationKind.AGENT,
      targetId: agent.id as UUID,
      targetName: agent.name,
      projectId: project.id as UUID,
    }));

  const sourceOwner = new ContextSourceOwner();
  let assistantDemoId: UUID | undefined;
  try {
    const history = await messages.findHistoryByConversationId(conversation.id as UUID, sourceOwner);
    assistantDemoId = history.find(message => message.role === 'assistant' && message.streamParts?.some(part => part.type === 'a2ui-message'))?.id;
  } finally { sourceOwner.close(); }
  const demoPayload = {
    text: 'Segue um cartão interativo gerado via A2UI (Markdown + superfície abaixo).',
    streamParts: demoStreamParts(),
  };

  if (!assistantDemoId) {
    await messages.createUserConversationMessage(
      conversation.id as UUID,
      [{ type: 'text', text: 'Mostre um exemplo de interface A2UI.' }],
      null,
    );
    await messages.createAssistantConversationMessage(conversation.id as UUID, demoPayload, null);
  } else {
    await messages.updateMessage(assistantDemoId, demoPayload);
  }

  const vitePort = process.env.LILKA_VITE_PORT ?? '5173';
  const viteHost = process.env.LILKA_VITE_HOST ?? 'localhost';
  const url = `http://${viteHost}:${vitePort}/projects/${project.id}/chat?conversation=${conversation.id}`;

  mkdirSync(join(process.cwd(), 'temp'), { recursive: true });
  const metaPath = join(process.cwd(), 'temp/a2ui-demo.json');
  writeFileSync(
    metaPath,
    JSON.stringify({ url, conversationId: conversation.id, projectId: project.id, agentId: agent.id, title: DEMO_TITLE }, null, 2),
  );

  console.log(`A2UI demo seeded.\nOpen: ${url}\nMeta: ${metaPath}`);

  await app.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
