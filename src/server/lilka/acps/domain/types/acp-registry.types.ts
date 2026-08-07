export type AcpRegistryNpxDistribution = {
  package: string;
  args?: string[];
  env?: Record<string, string>;
};

export type AcpRegistryBinaryPlatform = {
  archive: string;
  cmd: string;
  args?: string[];
  /** Optional because the upstream ACP registry does not publish checksums for every binary. */
  sha256?: string;
  env?: Record<string, string>;
};

export type AcpRegistryBinaryDistribution = Record<string, AcpRegistryBinaryPlatform>;

export type AcpRegistryAgent = {
  id: string;
  name: string;
  version: string;
  description: string;
  repository?: string;
  website?: string;
  authors?: string[];
  license?: string;
  icon?: string;
  distribution?: {
    npx?: AcpRegistryNpxDistribution;
    binary?: AcpRegistryBinaryDistribution;
  };
};

export type AcpRegistryDocument = {
  version: string;
  agents: AcpRegistryAgent[];
};

export type AcpCustomRegistryAgent = AcpRegistryAgent & {
  featured?: boolean;
  distributionType: 'npx' | 'binary' | 'path';
  pathCommand?: string;
  pathArgs?: string[];
};

export type ResolvedAcpInstallSpec = {
  registryId: string;
  name: string;
  version: string;
  command: string;
  args: string[];
  envData: Record<string, string>;
  distributionType: 'npx' | 'binary' | 'path';
};

export type AcpRegistryCatalogEntry = AcpRegistryAgent & {
  featured: boolean;
  distributionType: 'npx' | 'binary' | 'path' | 'unsupported';
  installedProviderId?: string;
};

export type AcpRegistryCatalog = {
  version: string;
  agents: AcpRegistryCatalogEntry[];
};
