import { Injectable } from '@nestjs/common';
import { ConnectorService } from '@/server/lilka/connectors/domain/services/connector.service';
import { KnowledgeConnectorReader, type KnowledgeConnectorTool } from '../../domain/contracts/knowledge-connector-reader.contract';

@Injectable()
export class KnowledgeConnectorReaderAdapter extends KnowledgeConnectorReader {
  constructor(private readonly connectors: ConnectorService) {
    super();
  }

  async tools(connectorId: string): Promise<KnowledgeConnectorTool[]> {
    const tools = await this.connectors.getToolDefinitionsForConnector(connectorId);
    return tools.map((tool) => ({
      ...tool,
      readOnly: tool.readOnly === true,
    }));
  }
}
