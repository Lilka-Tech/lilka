import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowseSessionsModule } from '../browse-sessions/browse-sessions.module';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { ConnectorEntity } from './domain/entities/connector.entity';
import { AsanaConnector } from './domain/providers/asana.connector';
import { GmailConnector } from './domain/providers/gmail.connector';
import { JiraConnector } from './domain/providers/jira.connector';
// Providers
import { NotionConnector } from './domain/providers/notion.connector';
import { OutlookConnector } from './domain/providers/outlook.connector';
import { SlackConnector } from './domain/providers/slack.connector';
import { TeamsConnector } from './domain/providers/teams.connector';
import { TrelloConnector } from './domain/providers/trello.connector';
import { WhatsAppConnector } from './domain/providers/whatsapp.connector';
import { ConnectorsRepository } from './domain/repositories/connectors.repository';
import { ConnectorService } from './domain/services/connector.service';
import { ConnectorRegistryService } from './domain/services/connector-registry.service';
import { ConnectorFormatter } from './inbound/formatters/connector.formatter';
import { ConnectorRouter } from './inbound/routers/connector.router';
import { ConnectorsRepositoryAdapter } from './outbound/adapters/connectors.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([ConnectorEntity]), OAuthConnectionsModule, BrowseSessionsModule],
  providers: [
    {
      provide: ConnectorsRepository,
      useClass: ConnectorsRepositoryAdapter,
    },
    ConnectorRegistryService,
    ConnectorService,
    ConnectorFormatter,
    ConnectorRouter,
    NotionConnector,
    GmailConnector,
    SlackConnector,
    WhatsAppConnector,
    OutlookConnector,
    TeamsConnector,
    TrelloConnector,
    JiraConnector,
    AsanaConnector,
  ],
  exports: [ConnectorService, ConnectorRegistryService],
})
export class ConnectorsModule {}
