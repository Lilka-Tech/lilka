export interface KnowledgeConnectorTool {
  name: string;
  execute?: (args: Record<string, unknown>) => Promise<unknown>;
}

export abstract class KnowledgeConnectorReader {
  abstract tools(connectorId: string): Promise<KnowledgeConnectorTool[]>;
}
