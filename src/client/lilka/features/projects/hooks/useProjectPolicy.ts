type ProjectPolicy = {
  defaultAllowMemberDownload: boolean;
  redactSecretsOnShare?: boolean;
};

export function useProjectPolicy(_remoteProjectId: string | null, _enabled = true) {
  return {
    policy: null as ProjectPolicy | null,
    isLoading: false,
    isError: false,
    error: null as Error | null,
    refetch: () => {},
    updatePolicy: (_next: Partial<ProjectPolicy>) => {},
    isUpdating: false,
    updateError: null as Error | null,
  };
}
