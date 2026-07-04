import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConnectorEntity } from './domain/entities/connector.entity';
import { ConnectorsRepository } from './domain/repositories/connectors.repository';
import { ConnectorsRepositoryAdapter } from './outbound/adapters/connectors.repository.adapter';
import { ConnectorRegistryService } from './domain/services/connector-registry.service';
import { ConnectorService } from './domain/services/connector.service';
import { ConnectorFormatter } from './inbound/formatters/connector.formatter';
import { ConnectorRouter } from './inbound/routers/connector.router';
import { OAuthConnectionsModule } from '../oauth-connections/oauth-connections.module';
import { BrowserModule } from '../browser/browser.module';

// Providers
import { NotionConnector } from './domain/providers/notion.connector';
import { GmailConnector } from './domain/providers/gmail.connector';
import { SlackConnector } from './domain/providers/slack.connector';
import { WhatsAppConnector } from './domain/providers/whatsapp.connector';
import { OutlookConnector } from './domain/providers/outlook.connector';
import { TeamsConnector } from './domain/providers/teams.connector';
import { TrelloConnector } from './domain/providers/trello.connector';
import { JiraConnector } from './domain/providers/jira.connector';
import { AsanaConnector } from './domain/providers/asana.connector';

@Module({
  imports: [
    TypeOrmModule.forFeature([ConnectorEntity]),
    OAuthConnectionsModule,
    BrowserModule,
  ],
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
