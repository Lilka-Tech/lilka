export interface PublishAgencyCommand {
  type: 'agent' | 'agency';
  name: string;
  description: string;
  packageJson: Record<string, unknown>;
  version?: string;
  price: number;
  currency: string;
  tags: string[];
}
