export interface KnowledgeConnectorTool {
  name: string;
  readOnly: boolean;
  execute?: (args: Record<string, unknown>) => Promise<unknown>;
}

export abstract class KnowledgeConnectorReader {
  abstract tools(connectorId: string): Promise<KnowledgeConnectorTool[]>;
}
