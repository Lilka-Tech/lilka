import { expect, test } from 'bun:test';
import { AsanaConnector } from '@/server/lilka/connectors/domain/providers/asana.connector';
import { GmailConnector } from '@/server/lilka/connectors/domain/providers/gmail.connector';
import { JiraConnector } from '@/server/lilka/connectors/domain/providers/jira.connector';
import { NotionConnector } from '@/server/lilka/connectors/domain/providers/notion.connector';
import { OutlookConnector } from '@/server/lilka/connectors/domain/providers/outlook.connector';
import { SlackConnector } from '@/server/lilka/connectors/domain/providers/slack.connector';
import { TeamsConnector } from '@/server/lilka/connectors/domain/providers/teams.connector';
import { TrelloConnector } from '@/server/lilka/connectors/domain/providers/trello.connector';
import { KnowledgeConnectorReaderAdapter } from '@/server/lilka/knowledge-labs/outbound/adapters/knowledge-connector-reader.adapter';

test('Knowledge only permits explicitly declared reads, including POST searches, never replies/moves/appends or unknown tools', async () => {
  const definitions = [
    GmailConnector,
    NotionConnector,
    SlackConnector,
    TrelloConnector,
    JiraConnector,
    TeamsConnector,
    AsanaConnector,
    OutlookConnector,
  ].flatMap((Provider) => new Provider({} as never).getToolDefinitions({ connectorId: 'fixture', accessToken: 'unused' }));
  definitions.push({
    name: 'unknown_list_and_modify',
    description: 'Unknown effect',
    group: 'connectors',
    parametersSchema: {},
    execute: async () => {
      throw new Error('must not execute');
    },
  });
  const adapter = new KnowledgeConnectorReaderAdapter({ getToolDefinitionsForConnector: async () => definitions } as never);
  const tools = await adapter.tools('fixture');
  const readonly = [
    'gmail_list_messages',
    'gmail_read_message',
    'gmail_search',
    'gmail_list_labels',
    'notion_search',
    'notion_read_page',
    'notion_query_database',
    'slack_list_channels',
    'slack_read_messages',
    'slack_search',
    'slack_list_users',
    'trello_list_boards',
    'trello_list_cards',
    'jira_search_issues',
    'teams_list_chats',
    'teams_read_messages',
    'asana_list_projects',
    'asana_list_tasks',
    'outlook_list_messages',
    'outlook_get_calendar',
  ];
  expect(
    tools
      .filter((tool) => tool.readOnly)
      .map((tool) => tool.name)
      .sort(),
  ).toEqual(readonly.sort());
  for (const name of [
    'gmail_reply_message',
    'slack_reply_thread',
    'notion_append_blocks',
    'trello_move_card',
    'trello_add_comment',
    'jira_transition_issue',
    'unknown_list_and_modify',
  ])
    expect(tools.find((tool) => tool.name === name)?.readOnly).toBeFalse();
});
