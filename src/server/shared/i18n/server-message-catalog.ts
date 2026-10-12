/** English product messages. Source templates support legacy domain errors at the RPC boundary. */
export const SERVER_MESSAGE_CATALOG = [
  {
    key: 'errors.behaviors.revisionConflict',
    source: 'BEHAVIOR_PROMPT_REVISION_CONFLICT',
    en: 'This prompt changed since you opened it. Reload it before saving.',
  },
  { key: 'errors.behaviors.projectRequired', source: 'BEHAVIOR_PROJECT_REQUIRED', en: 'Select a project to manage its behaviors.' },
  { key: 'errors.behaviors.invalidPrompt', source: 'INVALID_BEHAVIOR_PROMPT', en: 'Enter a prompt between 1 and 100,000 characters.' },
  { key: 'errors.behaviors.projectNotFound', source: 'BEHAVIOR_PROJECT_NOT_FOUND', en: 'The behavior project was not found.' },
  { key: 'errors.behaviors.agentScopeMismatch', source: 'BEHAVIOR_AGENT_SCOPE_MISMATCH', en: 'This behavior agent belongs to another project.' },
  { key: 'errors.worktrees.noCheckoutToSelect', source: 'This project has no Git checkout to select.', en: 'This project has no Git checkout to select.' },
  {
    key: 'errors.worktrees.terminalProjectRootRequired',
    source: 'The terminal must use the configured project folder.',
    en: 'The terminal must use the configured project folder.',
  },
  {
    key: 'errors.acps.invalidAcpRegistryIdentifier',
    source: 'Identificador de registry ACP inválido.',
    en: 'Invalid ACP registry identifier.',
  },
  {
    key: 'errors.acps.acpInstallationCannotCrossSymbolicLinks',
    source: 'A instalação ACP não pode atravessar links simbólicos.',
    en: 'ACP installation cannot cross symbolic links.',
  },
  {
    key: 'errors.acps.expectedCommandNotFoundAfterExtraction',
    source: 'Comando esperado não encontrado após extração: {0}',
    en: 'Expected command not found after extraction: {0}',
  },
  {
    key: 'errors.acps.invalidAcpBinaryChecksumExpectedReceived',
    source: 'Checksum inválido para binário ACP (esperado {0}, recebido {1}).',
    en: 'Invalid ACP binary checksum (expected {0}, received {1}).',
  },
  {
    key: 'errors.acps.couldNotDownloadTheAcpBinaryWith',
    source: 'Falha ao baixar binário ACP com curl (código {0}).',
    en: 'Could not download the ACP binary with curl (exit code {0}).',
  },
  {
    key: 'errors.acps.couldNotDownloadTheAcpBinary',
    source: 'Falha ao baixar binário ACP ({0}).',
    en: 'Could not download the ACP binary ({0}).',
  },
  {
    key: 'errors.acps.couldNotExtractTheZipArchive',
    source: 'Falha ao extrair arquivo ZIP.',
    en: 'Could not extract the ZIP archive.',
  },
  {
    key: 'errors.acps.couldNotExtractTheTarArchive',
    source: 'Falha ao extrair arquivo TAR.',
    en: 'Could not extract the TAR archive.',
  },
  {
    key: 'errors.acps.unsupportedPlatformForAcpInstallation',
    source: 'Plataforma não suportada para instalação ACP: {0}',
    en: 'Unsupported platform for ACP installation: {0}',
  },
  {
    key: 'errors.acps.invalidAcpRequirementIdentity',
    source: 'Identidade do requisito ACP inválida',
    en: 'Invalid ACP requirement identity',
  },
  {
    key: 'errors.acps.invalidAcpRegistry',
    source: 'Registry ACP inválido',
    en: 'Invalid ACP registry',
  },
  {
    key: 'errors.acps.localAcpNotFound',
    source: 'ACP local não encontrado',
    en: 'Local ACP not found',
  },
  {
    key: 'errors.acps.acpAgentWasNotFoundInThe',
    source: 'Agente ACP "{0}" não encontrado no registry.',
    en: 'ACP agent "{0}" was not found in the registry.',
  },
  {
    key: 'errors.acps.agentHasNoBinaryFor',
    source: 'Agente "{0}" não possui binário para {1}.',
    en: 'Agent "{0}" has no binary for {1}.',
  },
  {
    key: 'errors.acps.agentHasNoSupportedDistribution',
    source: 'Agente "{0}" não possui distribuição suportada.',
    en: 'Agent "{0}" has no supported distribution.',
  },
  {
    key: 'errors.acps.customAgentHasAnInvalidDistribution',
    source: 'Agente custom "{0}" com distribuição inválida.',
    en: 'Custom agent "{0}" has an invalid distribution.',
  },
  {
    key: 'errors.acps.commandWasNotFoundInPathInstall',
    source: 'Comando "{0}" não encontrado no PATH. Instale o Kiro CLI antes de continuar: https://kiro.dev/docs/cli/acp',
    en: 'Command "{0}" was not found in PATH. Install Kiro CLI before continuing: https://kiro.dev/docs/cli/acp',
  },
  {
    key: 'errors.acps.acpNameAndCommandCannotBeEmpty',
    source: 'Nome e comando do ACP não podem ficar vazios.',
    en: 'ACP name and command cannot be empty.',
  },
  {
    key: 'errors.acps.agentHasNoBinaryDistribution',
    source: 'Agente "{0}" não possui distribuição binária.',
    en: 'Agent "{0}" has no binary distribution.',
  },
  {
    key: 'errors.acps.acpProviderDoesNotSupportSigningIn',
    source: 'O provedor ACP "{0}" não oferece login pelo Console.',
    en: 'ACP provider "{0}" does not support signing in through Console.',
  },
  {
    key: 'errors.acps.acpProviderNotFound',
    source: 'Provedor ACP não encontrado.',
    en: 'ACP provider not found.',
  },
  {
    key: 'errors.acps.acpIsStillUsedByAgentsUpdate',
    source: 'ACP ainda utilizado por agentes: {0}. Atualize as referências antes de excluir. Nenhum recurso foi alterado.',
    en: 'ACP is still used by agents: {0}. Update the references before deleting it. No resources were changed.',
  },
  {
    key: 'errors.acps.acpIsStillReferencedByTheHarness',
    source: 'ACP ainda referenciado pelo Harness dos projetos {0}. Remova a referência pelo projeto antes de excluir.',
    en: 'ACP is still referenced by the Harness of projects {0}. Remove the project reference before deleting it.',
  },
  {
    key: 'errors.agencies.invalidAgencyPackageMissingName',
    source: 'Pacote de agência inválido: nome ausente.',
    en: 'Invalid agency package: missing name.',
  },
  {
    key: 'errors.agencies.invalidAgencyVPackageOrderIsNo',
    source: 'Pacote de agência v0 inválido: "order" não é mais aceito; use entryStepRef e nextStepRefs.',
    en: 'Invalid agency v0 package: "order" is no longer accepted; use entryStepRef and nextStepRefs.',
  },
  {
    key: 'errors.agencies.invalidAgentPackageEntrypointNotFound',
    source: 'Pacote de agente inválido: entrypoint não encontrado.',
    en: 'Invalid agent package: entrypoint not found.',
  },
  {
    key: 'errors.agencies.agencyEntrypointNotFound',
    source: 'Entrada da agência não encontrada: {0}',
    en: 'Agency entrypoint not found: {0}',
  },
  {
    key: 'errors.agencies.unsupportedPackageType',
    source: 'Tipo de pacote não suportado: {0}',
    en: 'Unsupported package type: {0}',
  },
  {
    key: 'errors.agencies.stepReferenceNotFound',
    source: 'Referência de step não encontrada: {0} -> {1}',
    en: 'Step reference not found: {0} -> {1}',
  },
  {
    key: 'errors.agencies.invalidPackageAgentHasNoName',
    source: 'Pacote inválido: agente sem nome.',
    en: 'Invalid package: agent has no name.',
  },
  {
    key: 'errors.agencies.thisPackageRequiresToolsButTheLocal',
    source: 'Este pacote requer tools, mas o catálogo de tools local não está disponível.',
    en: 'This package requires tools, but the local tool catalog is unavailable.',
  },
  {
    key: 'errors.agencies.toolsRequiredByThePackageAreUnavailable',
    source: 'Tools requeridas pelo pacote não estão disponíveis: {0}',
    en: 'Tools required by the package are unavailable: {0}',
  },
  {
    key: 'errors.agencies.invalidPackage',
    source: 'Pacote inválido.',
    en: 'Invalid package.',
  },
  {
    key: 'errors.agencies.onlyAgentOrAgencyPackagesCanBe',
    source: 'Somente pacotes de agente ou agência podem ser importados por este endpoint.',
    en: 'Only agent or agency packages can be imported through this endpoint.',
  },
  {
    key: 'errors.agencies.ambiguousLegacyPackagePublishExplicitEntrysteprefAnd',
    source: 'Pacote legado ambíguo: publique entryStepRef e nextStepRefs explícitos; a conversão aceita apenas etapas lineares com order único.',
    en: 'Ambiguous legacy package: publish explicit entryStepRef and nextStepRefs; conversion accepts only linear steps with unique order values.',
  },
  {
    key: 'errors.agents.theProjectAgentHasNoOwnerConfigured',
    source: 'O agente de projeto está sem proprietário configurado.',
    en: 'The project agent has no owner configured.',
  },
  {
    key: 'errors.agents.thisAgentBelongsToAnotherProjectImport',
    source: 'O agente pertence a outro projeto. Importe uma cópia para usá-lo aqui.',
    en: 'This agent belongs to another project. Import a copy to use it here.',
  },
  {
    key: 'errors.agents.thisNativeAgentsIdentityIsProtectedName',
    source: 'A identidade deste agente nativo é protegida: nome, tipo e escopo não podem ser alterados. A configuração de execução permanece disponível.',
    en: "This native agent's identity is protected: name, type, and scope cannot be changed. Execution configuration remains available.",
  },
  {
    key: 'errors.agents.configureTheSourceAgentsMissingBackendsBefore',
    source: 'Configure os backends ausentes do agente de origem antes de copiá-lo. Nenhum backend será ignorado na cópia.',
    en: "Configure the source agent's missing backends before copying it. No backend will be omitted from the copy.",
  },
  {
    key: 'errors.connectors.asanaAccessIsNotAuthenticated',
    source: 'Acesso não autenticado para o Asana.',
    en: 'Asana access is not authenticated.',
  },
  {
    key: 'errors.connectors.noAccessibleJiraSiteWasFoundFor',
    source: 'Nenhum site do Jira acessível encontrado para as credenciais fornecidas.',
    en: 'No accessible Jira site was found for the supplied credentials.',
  },
  {
    key: 'errors.connectors.jiraAccessIsNotAuthenticated',
    source: 'Acesso não autenticado para o Jira.',
    en: 'Jira access is not authenticated.',
  },
  {
    key: 'errors.connectors.outlookAccessIsNotAuthenticated',
    source: 'Acesso não autenticado para o Outlook.',
    en: 'Outlook access is not authenticated.',
  },
  {
    key: 'errors.connectors.slackConnectorAccessIsNotAuthenticated',
    source: 'Acesso não autenticado para o conector Slack.',
    en: 'Slack connector access is not authenticated.',
  },
  {
    key: 'errors.connectors.microsoftTeamsAccessIsNotAuthenticated',
    source: 'Acesso não autenticado para o Microsoft Teams.',
    en: 'Microsoft Teams access is not authenticated.',
  },
  {
    key: 'errors.connectors.provideTheTrelloApiKeyAndToken',
    source: 'A API Key e o Token do Trello devem ser fornecidos nas configurações do conector.',
    en: 'Provide the Trello API Key and Token in the connector settings.',
  },
  {
    key: 'errors.connectors.trelloAuthenticationIsPendingProvideTheApi',
    source: 'Autenticação do Trello pendente. Forneça API Key e Token nas configurações.',
    en: 'Trello authentication is pending. Provide the API Key and Token in settings.',
  },
  {
    key: 'errors.connectors.connectorNotFound',
    source: 'Connector não encontrado.',
    en: 'Connector not found.',
  },
  {
    key: 'errors.connectors.providerIsNotSupported',
    source: 'Provider {0} não suportado.',
    en: 'Provider {0} is not supported.',
  },
  {
    key: 'errors.connectors.unknownErrorWhileTestingTheConnection',
    source: 'Erro desconhecido ao testar conexão.',
    en: 'Unknown error while testing the connection.',
  },
  {
    key: 'errors.conversations.agencyNotFound',
    source: 'Agência não encontrada.',
    en: 'Agency not found.',
  },
  {
    key: 'errors.conversations.theAgencyBelongsToAnotherProject',
    source: 'A agência pertence a outro projeto.',
    en: 'The agency belongs to another project.',
  },
  {
    key: 'errors.conversations.agentNotFound',
    source: 'Agente não encontrado.',
    en: 'Agent not found.',
  },
  {
    key: 'errors.conversations.conversationNotFound',
    source: 'Conversa não encontrada.',
    en: 'Conversation not found.',
  },
  {
    key: 'errors.conversations.theConversationTitleMustContainBetweenAnd',
    source: 'O título da conversa deve conter entre 1 e 200 caracteres.',
    en: 'The conversation title must contain between 1 and 200 characters.',
  },
  {
    key: 'errors.git-status.chooseOnlyOneForcepushOption',
    source: 'Escolha apenas um tipo de push forçado.',
    en: 'Choose only one force-push option.',
  },
  {
    key: 'errors.git-status.projectNotFoundOrHasNoWorkspace',
    source: 'Projeto não encontrado ou sem pasta de workspace.',
    en: 'Project not found or has no workspace folder.',
  },
  {
    key: 'errors.git-status.theHomeProjectDoesNotSupportGit',
    source: 'O projeto Home não suporta operações Git.',
    en: 'The Home project does not support Git operations.',
  },
  {
    key: 'errors.git-status.noGitRepositoriesWereFoundInThis',
    source: 'Nenhum repositório Git encontrado neste projeto.',
    en: 'No Git repositories were found in this project.',
  },
  {
    key: 'errors.git-status.invalidOrInaccessibleRepository',
    source: 'Repositório inválido ou inacessível.',
    en: 'Invalid or inaccessible repository.',
  },
  {
    key: 'errors.git-status.theRepositoryIsOutsideTheProjectBoundary',
    source: 'Repositório fora do boundary do projeto.',
    en: 'The repository is outside the project boundary.',
  },
  {
    key: 'errors.harness.theOriginChangedRefreshBeforeConfirming',
    source: 'A origem mudou; atualize a revisão antes de confirmar.',
    en: 'The origin changed; refresh before confirming.',
  },
  {
    key: 'errors.harness.harnessActivationIsAlreadyInProgress',
    source: 'A ativação do Harness já está em andamento.',
    en: 'Harness activation is already in progress.',
  },
  {
    key: 'errors.harness.thePreviousHarnessActivationMustBeRecovered',
    source: 'A ativação anterior do Harness precisa ser recuperada no reinício.',
    en: 'The previous Harness activation must be recovered on restart.',
  },
  {
    key: 'errors.harness.waitForHarnessActivationToFinish',
    source: 'Aguarde a ativação do Harness em andamento.',
    en: 'Wait for Harness activation to finish.',
  },
  {
    key: 'errors.harness.waitForHarnessActivationBeforeChangingIts',
    source: 'Aguarde a ativação do Harness antes de alterar sua localização.',
    en: 'Wait for Harness activation before changing its location.',
  },
  {
    key: 'errors.harness.disableHarnessSharingBeforeChangingItsLocation',
    source: 'Desative o compartilhamento do Harness antes de alterar sua localização. Os arquivos existentes serão preservados.',
    en: 'Disable Harness sharing before changing its location. Existing files will be preserved.',
  },
  {
    key: 'errors.harness.enterTheDestinationPathForCloningThe',
    source: 'Informe o caminho de destino para clonar o repositório de harness.',
    en: 'Enter the destination path for cloning the Harness repository.',
  },
  {
    key: 'errors.harness.theDestinationIsAlreadyAGitRepository',
    source: 'O caminho de destino já é um repositório Git. Escolha uma pasta vazia para clonar.',
    en: 'The destination is already a Git repository. Choose an empty folder to clone into.',
  },
  {
    key: 'errors.harness.explicitlyEnableHarnessSharingBeforeThisAction',
    source: 'Ative explicitamente o compartilhamento do Harness antes desta ação.',
    en: 'Explicitly enable Harness sharing before this action.',
  },
  {
    key: 'errors.improvements.doesNotBelongToTheProposalsProject',
    source: '{0} não pertence ao projeto da proposta.',
    en: "{0} does not belong to the proposal's project.",
  },
  {
    key: 'errors.improvements.scopeValidationIsUnavailable',
    source: 'Validação de escopo indisponível.',
    en: 'Scope validation is unavailable.',
  },
  {
    key: 'errors.knowledge-labs.theProjectSpecifiedForTheKnowledgeLab',
    source: 'O projeto informado para o Knowledge Lab não existe.',
    en: 'The project specified for the Knowledge Lab does not exist.',
  },
  {
    key: 'errors.marketplace-catalog.theSelectedPackageIsNotAnAgency',
    source: 'O pacote selecionado não é uma agência.',
    en: 'The selected package is not an agency.',
  },
  {
    key: 'errors.memories.mempalaceIsConnectedButItsMemoryDatabase',
    source: 'O MemPalace está conectado, mas o banco de memória ainda não existe. Nenhum banco foi criado por esta consulta de estado.',
    en: 'MemPalace is connected, but its memory database does not exist yet. This status query did not create a database.',
  },
  {
    key: 'errors.memories.mempalaceReturnedAFailureDiagnosticAConnected',
    source: 'O MemPalace retornou um diagnóstico de falha. A conexão do processo não confirma a integridade do banco de memória.',
    en: 'MemPalace returned a failure diagnostic. A connected process does not confirm memory database integrity.',
  },
  {
    key: 'errors.messages.thereIsNoPendingAcpQuestionFor',
    source: 'Não há pergunta ACP pendente para esta geração.',
    en: 'There is no pending ACP question for this generation.',
  },
  {
    key: 'errors.messages.acpHasAnActiveSessionStopThe',
    source: 'ACP possui uma sessão ativa. Encerre a execução e feche a conversa que utiliza esse backend antes de excluir. Nenhum recurso foi alterado.',
    en: 'ACP has an active session. Stop the run and close the conversation using this backend before deleting it. No resources were changed.',
  },
  {
    key: 'errors.messages.theConversationStillHasAnActiveAcp',
    source: 'A conversa ainda possui uma execução ACP ativa. Encerre a execução antes de excluir.',
    en: 'The conversation still has an active ACP run. Stop the run before deleting it.',
  },
  {
    key: 'errors.messages.theGenerationIsNoLongerActive',
    source: 'A geração não está mais ativa.',
    en: 'The generation is no longer active.',
  },
  {
    key: 'errors.messages.lilkacontextpreparationfailedTheMinimumRequestUsesApproximatelyTokens',
    source: 'LILKA_CONTEXT_PREPARATION_FAILED: o request mínimo ocupa cerca de {0} tokens para um limite seguro de {1}',
    en: 'LILKA_CONTEXT_PREPARATION_FAILED: the minimum request uses approximately {0} tokens against a safe limit of {1}',
  },
  {
    key: 'errors.messages.compactionReturnedAnEmptySummary',
    source: 'a compactação retornou um resumo vazio',
    en: 'compaction returned an empty summary',
  },
  {
    key: 'errors.messages.theAgentWasInterruptedOrDidNot',
    source: 'O agente "{0}" foi interrompido ou não retornou uma resposta.',
    en: 'the agent "{0}" was interrupted or did not return a response',
  },
  {
    key: 'errors.messages.theRequestRemainedAboveTheSafeLimit',
    source: 'o request continuou acima do limite seguro mesmo depois da compactação automática',
    en: 'the request remained above the safe limit after automatic compaction',
  },
  {
    key: 'errors.messages.theAgentsMinimumPayloadExceedsTheContext',
    source: 'o payload mínimo do agente ultrapassa a janela mesmo sem o histórico anterior',
    en: "the agent's minimum payload exceeds the context window even without earlier history",
  },
  {
    key: 'errors.messages.progressiveHistoryReductionDidNotConvergeOn',
    source: 'a redução progressiva do histórico não convergiu para a janela segura',
    en: 'progressive history reduction did not converge on the safe context window',
  },
  {
    key: 'errors.models.theModelNameCannotBeEmpty',
    source: 'O nome do modelo não pode ficar vazio.',
    en: 'The model name cannot be empty.',
  },
  {
    key: 'errors.models.aModelWithThisNameAlreadyExists',
    source: 'Já existe um modelo com esse nome neste provider. Selecione o modelo existente ou escolha outro nome.',
    en: 'A model with this name already exists in this provider. Select the existing model or choose another name.',
  },
  {
    key: 'errors.models.modelNotFoundRefreshTheList',
    source: 'Modelo não encontrado. Atualize a lista.',
    en: 'Model not found. Refresh the list.',
  },
  {
    key: 'errors.models.aModelWithThisNameAlreadyExists.2',
    source: 'Já existe um modelo com esse nome neste provider. Escolha outro nome. Nenhum recurso foi alterado.',
    en: 'A model with this name already exists in this provider. Choose another name. No resources were changed.',
  },
  {
    key: 'errors.models.thisModelIsStillReferencedByAgents',
    source: 'Este modelo ainda está referenciado por agentes, preferências, Harness ou uma execução ativa. Atualize essas referências antes de excluir.',
    en: 'This model is still referenced by agents, preferences, Harness, or an active run. Update those references before deleting it.',
  },
  {
    key: 'errors.models.configureAnApiKeyOrAuthenticationFields',
    source: 'Configure uma API key ou campos de autenticação antes de testar.',
    en: 'Configure an API key or authentication fields before testing.',
  },
  {
    key: 'errors.projects.theHarnessRepositoryFolderDoesNotExist',
    source: 'A pasta do repositório de harness não existe ou não pode ser acessada.',
    en: 'The Harness repository folder does not exist or cannot be accessed.',
  },
  {
    key: 'errors.projects.thisHarnessRepositoryIsAlreadyLinkedTo',
    source: 'Este repositório de harness já está vinculado a outro projeto. Cada harness pertence a um único projeto.',
    en: 'This Harness repository is already linked to another project. Each Harness belongs to a single project.',
  },
  {
    key: 'errors.projects.theDedicatedHarnessRepositoryMustBeOutside',
    source: 'O repositório de harness dedicado deve ficar fora da pasta do projeto.',
    en: 'The dedicated Harness repository must be outside the project folder.',
  },
  {
    key: 'errors.projects.theProjectAlreadyHasAnEmbeddedHarness',
    source:
      'O projeto já possui um harness embutido em .agents. Remova-o antes de vincular um repositório de harness dedicado — um projeto só pode ter um harness.',
    en: 'The project already has an embedded Harness in .agents. Remove it before linking a dedicated Harness repository; a project can have only one Harness.',
  },
  {
    key: 'errors.projects.selectASpecificFolderForTheHarness',
    source: 'Selecione uma pasta específica para o repositório de harness, não a raiz do sistema de arquivos.',
    en: 'Select a specific folder for the Harness repository, not the filesystem root.',
  },
  {
    key: 'errors.projects.theHarnessRepositoryCannotBeTheHome',
    source: 'O repositório de harness não pode ser a pasta pessoal (home). Selecione uma pasta dedicada.',
    en: 'The Harness repository cannot be the home folder. Select a dedicated folder.',
  },
  {
    key: 'errors.projects.theProjectHasResourcesThatMustBe',
    source: 'O projeto possui recursos que precisam ser removidos pelo seu próprio fluxo antes da exclusão: {0}. Nenhum recurso foi alterado.',
    en: 'The project has resources that must be removed through their own workflows before deletion: {0}. No resources were changed.',
  },
  {
    key: 'errors.projects.symbolicLinksAreNotAllowedInHarness',
    source: 'Links simbólicos não são aceitos nos diretórios do Harness.',
    en: 'Symbolic links are not allowed in Harness directories.',
  },
  {
    key: 'errors.projects.theHarnessResourceseventsDirectoryMustBeA',
    source: 'O diretório de recursos/eventos do Harness deve ser uma pasta.',
    en: 'The Harness resources/events directory must be a folder.',
  },
  {
    key: 'errors.projects.symbolicLinksAreNotAllowedInThe',
    source: 'Links simbólicos não são aceitos no Harness: {0}',
    en: 'Symbolic links are not allowed in the Harness: {0}',
  },
  {
    key: 'errors.projects.couldNotValidateTheExistingHarnessAt',
    source: 'Não foi possível validar o Harness existente em {0}.',
    en: 'Could not validate the existing Harness at {0}.',
  },
  {
    key: 'errors.projects.folderContainsAHarnessFromAnotherProject',
    source: 'A pasta {0} contém um Harness originado por outro projeto e não pode ser adotada silenciosamente.',
    en: 'Folder {0} contains a Harness from another project and cannot be adopted silently.',
  },
  {
    key: 'errors.projects.folderContainsAnInvalidHarnessAndCannot',
    source: 'A pasta {0} contém um Harness inválido e não pode ser adotada silenciosamente.',
    en: 'Folder {0} contains an invalid Harness and cannot be adopted silently.',
  },
  {
    key: 'errors.projects.selectTheRootFolderOfAGit',
    source: 'Selecione a pasta raiz de um repositório Git.',
    en: 'Select the root folder of a Git repository.',
  },
  {
    key: 'errors.projects.theSelectedFolderDoesNotExistOr',
    source: 'A pasta selecionada não existe ou não pode ser acessada.',
    en: 'The selected folder does not exist or cannot be accessed.',
  },
  {
    key: 'errors.projects.theHomeFolderIsReservedForThe',
    source: 'A pasta pessoal é reservada ao projeto Default. Selecione a raiz de um repositório Git ou uma pasta com repositórios em filhos diretos.',
    en: 'The home folder is reserved for the Default project. Select a Git repository root or a folder with repositories in its immediate children.',
  },
  {
    key: 'errors.projects.couldNotInspectGitRepositoriesInThe',
    source: 'Não foi possível inspecionar os repositórios Git da pasta selecionada.',
    en: 'Could not inspect Git repositories in the selected folder.',
  },
  {
    key: 'errors.projects.selectTheGitRepositoryRoot',
    source: 'Selecione a raiz do repositório Git: {0}',
    en: 'Select the Git repository root: {0}',
  },
  {
    key: 'errors.projects.noGitRepositoriesFoundSelectARepository',
    source: 'Nenhum repositório Git encontrado. Selecione a raiz de um repositório ou uma pasta com repositórios em filhos diretos.',
    en: 'No Git repositories found. Select a repository root or a folder with repositories in its immediate children.',
  },
  {
    key: 'errors.projects.configureTheAcpMappingInProfileFor',
    source: 'Configure no Perfil o mapeamento ACP para: {0}',
    en: 'Configure the ACP mapping in Profile for: {0}',
  },
  {
    key: 'errors.projects.noRemoteRepositoryIsLinkedToThis',
    source: 'Nenhum repositório remoto atrelado a este projeto.',
    en: 'No remote repository is linked to this project.',
  },
  {
    key: 'errors.projects.noRepositoriesSelectedForDownload',
    source: 'Nenhum repositório selecionado para download.',
    en: 'No repositories selected for download.',
  },
  {
    key: 'errors.projects.theDefaulthomeProjectIsProtectedAndCannot',
    source: 'O projeto Default/Home é protegido e não pode ser excluído. Você pode renomeá-lo e editar suas configurações.',
    en: 'The Default/Home project is protected and cannot be deleted. You can rename it and edit its settings.',
  },
  {
    key: 'errors.projects.repositoryNameIsRequired',
    source: 'Nome do repositório é obrigatório.',
    en: 'Repository name is required.',
  },
  {
    key: 'errors.projects.invalidRepositoryUrl',
    source: 'URL de repositório inválida.',
    en: 'Invalid repository URL.',
  },
  {
    key: 'errors.projects.aProjectCanHaveAtMostRemote',
    source: 'Limite de 32 repositórios remotos por projeto.',
    en: 'A project can have at most 32 remote repositories.',
  },
  {
    key: 'errors.providers.theProviderNameCannotBeEmpty',
    source: 'O nome do provider não pode ficar vazio.',
    en: 'The provider name cannot be empty.',
  },
  {
    key: 'errors.providers.providerNotFound',
    source: 'Provider não encontrado.',
    en: 'Provider not found.',
  },
  {
    key: 'errors.providers.aSystemProvidersNameIdentifiesItsIntegration',
    source: 'O nome de um provider de sistema identifica sua integração e não pode ser alterado nem atribuído a um provider customizado.',
    en: "A system provider's name identifies its integration and cannot be changed or assigned to a custom provider.",
  },
  {
    key: 'errors.providers.cannotDeleteTheProviderModelsAreStill',
    source:
      'Não é possível excluir o provider: modelos ainda utilizados por agentes, preferências, Harness ou execução ativa: {0}. Atualize essas referências antes de excluir. Nenhum recurso foi alterado.',
    en: 'Cannot delete the provider: models are still used by agents, preferences, Harness, or an active run: {0}. Update those references before deleting it. No resources were changed.',
  },
  {
    key: 'errors.providers.cannotDeleteTheProviderReferencedByThe',
    source: 'Não é possível excluir o provider: referenciado pelo Harness dos projetos {0}. Remova a referência pelo projeto antes de excluir.',
    en: 'Cannot delete the provider: referenced by the Harness of projects {0}. Remove the project reference before deleting it.',
  },
  {
    key: 'errors.recordings.invalidRecordingProject',
    source: 'Projeto da gravação inválido.',
    en: 'Invalid recording project.',
  },
  {
    key: 'errors.recordings.invalidRecordingFilename',
    source: 'Nome de arquivo da gravação inválido.',
    en: 'Invalid recording filename.',
  },
  {
    key: 'errors.recordings.theRecordingsFolderCannotCrossSymbolicLinks',
    source: 'A pasta de gravações não pode atravessar links simbólicos ou arquivos.',
    en: 'The recordings folder cannot cross symbolic links or files.',
  },
  {
    key: 'errors.recordings.theRecordingPathIsNotARegular',
    source: 'O arquivo da gravação não é um arquivo regular. O registro foi preservado.',
    en: 'The recording path is not a regular file. Its record was preserved.',
  },
  {
    key: 'errors.recordings.recordingRecoveryFailedBackupPreserved',
    source: 'Falha na recuperação da gravação. Backup preservado: {0}',
    en: 'Recording recovery failed. Backup preserved: {0}',
  },
  {
    key: 'errors.recordings.theRecordingNameMustContainBetweenAnd',
    source: 'O nome da gravação deve conter entre 1 e 255 caracteres.',
    en: 'The recording name must contain between 1 and 255 characters.',
  },
  {
    key: 'errors.recordings.recordingDurationMustBePositive',
    source: 'A duração da gravação deve ser positiva.',
    en: 'Recording duration must be positive.',
  },
  {
    key: 'errors.recordings.recordingProjectNotFound',
    source: 'Projeto da gravação não encontrado.',
    en: 'Recording project not found.',
  },
  {
    key: 'errors.recordings.creationFailedTheFileIsAwaitingRecovery',
    source: 'Falha na criação; arquivo pendente de recuperação: {0}',
    en: 'Creation failed; the file is awaiting recovery: {0}',
  },
  {
    key: 'errors.recordings.theRecordingBelongsToAnotherProject',
    source: 'A gravação pertence a outro projeto.',
    en: 'The recording belongs to another project.',
  },
  {
    key: 'errors.skills.couldNotFetchSkills',
    source: 'Falha ao buscar skills: {0}',
    en: 'Could not fetch skills: {0}',
  },
  {
    key: 'errors.skills.aGroupNamedAlreadyExists',
    source: 'Já existe um grupo com o nome "{0}"',
    en: 'A group named "{0}" already exists',
  },
  {
    key: 'errors.skills.aSkillWithThisNameAlreadyExists',
    source: 'Já existe uma skill com este nome',
    en: 'A skill with this name already exists',
  },
  {
    key: 'errors.skills.aFileWithThisPathAlreadyExists',
    source: 'Já existe um arquivo com este caminho',
    en: 'A file with this path already exists',
  },
  {
    key: 'errors.skills.invalidSkillNameUseAMoreDescriptive',
    source: 'Nome de skill inválido (use algo mais descritivo)',
    en: 'Invalid skill name (use a more descriptive name)',
  },
  {
    key: 'errors.skills.invalidDescription',
    source: 'Descrição inválida',
    en: 'Invalid description',
  },
  {
    key: 'errors.skills.aDirectoryAlreadyExistsForTheDestination',
    source: 'Já existe um diretório para a skill de destino',
    en: 'A directory already exists for the destination skill',
  },
  {
    key: 'errors.tasks.commandTasksRequireProjectidCommandidAndAgentid',
    source: 'Tarefas de comando exigem projectId, commandId e agentId. O comando pode ter sido excluído.',
    en: 'Command tasks require projectId, commandId, and agentId. The command may have been deleted.',
  },
  {
    key: 'errors.tasks.taskProjectNotFound',
    source: 'Projeto da tarefa não encontrado.',
    en: 'Task project not found.',
  },
  {
    key: 'errors.tasks.commandNotFoundInThisProject',
    source: 'Comando não encontrado neste projeto.',
    en: 'Command not found in this project.',
  },
  {
    key: 'errors.tasks.executionAgentNotFoundInThisProject',
    source: 'Agente executor não encontrado neste projeto.',
    en: 'Execution agent not found in this project.',
  },
  {
    key: 'errors.tasks.chooseACheckoutOrWorktreeForTask',
    source: 'Escolha um checkout ou worktree para a task {0} antes de executá-la.',
    en: 'Choose a checkout or worktree for task {0} before running it.',
  },
  {
    key: 'errors.tools.unavailableForAssignmentStateCheckTheExecutor',
    source: 'Indisponível para associação: estado {0}; revise executor, runtime e aprovação da revisão.',
    en: 'Unavailable for assignment: state {0}; check the executor, runtime, and revision approval.',
  },
  {
    key: 'errors.tools.persistedMetadataForAttachedMcpConnectionAnd',
    source: 'Metadata persistida do MCP anexado {0}; conexão e eficácia não foram verificadas nesta consulta.',
    en: 'Persisted metadata for attached MCP {0}; connection and functionality were not verified by this query.',
  },
  {
    key: 'errors.tools.cannotDeletePackToolsAreAssignedTo',
    source:
      'Não é possível excluir o pack "{0}": há tools associadas a {1} agente(s) ou usadas por {2} outra(s) tool(s). Desassocie as permissões e remova as dependências antes de excluir.',
    en: 'Cannot delete pack "{0}": tools are assigned to {1} agent(s) or used by {2} other tool(s). Remove permissions and dependencies before deleting it.',
  },
  {
    key: 'errors.tools.thisToolIsAssignedToAgentsAnd',
    source: 'Esta tool está associada a {0} agente(s) e é usada por {1} outra(s) tool(s). Desassocie as permissões e remova as dependências antes de excluir.',
    en: 'This tool is assigned to {0} agent(s) and used by {1} other tool(s). Remove permissions and dependencies before deleting it.',
  },
  {
    key: 'errors.tools.permissionIsOutsideTheExecutionProjectTool',
    source: 'Permissão fora do projeto da execução; ferramenta omitida.',
    en: 'Permission is outside the execution project; tool omitted.',
  },
  {
    key: 'errors.tools.revisionApprovedAndConfiguredForThisProject',
    source: 'Revisão aprovada e configurada para este projeto.',
    en: 'Revision approved and configured for this project.',
  },
  {
    key: 'errors.tools.automaticallyAddedToStepsThatNeedTo',
    source: 'Adicionada automaticamente em steps que precisam rotear a task para o próximo passo ou para Finalizado/Falha.',
    en: 'Automatically added to steps that need to route the task to the next step or to Finalizado/Falha.',
  },
  {
    key: 'errors.tools.automaticallyAddedWhileRunningACompatibleAgency',
    source: 'Adicionada automaticamente durante a execução de uma task de agência compatível.',
    en: 'Automatically added while running a compatible agency task.',
  },
  {
    key: 'errors.tools.theRecordingIsEmpty',
    source: 'A gravação está vazia.',
    en: 'The recording is empty.',
  },
  {
    key: 'errors.tools.couldNotProcessTheRecording',
    source: 'Não foi possível processar a gravação.',
    en: 'Could not process the recording.',
  },
  {
    key: 'errors.triggers.triggerNameCannotBeEmpty',
    source: 'Nome do trigger não pode ser vazio',
    en: 'Trigger name cannot be empty',
  },
  {
    key: 'errors.worktrees.projectNotFound',
    source: 'Projeto não encontrado.',
    en: 'Project not found.',
  },
  {
    key: 'errors.worktrees.importedWorkspaceNotFoundInThisProject',
    source: 'Workspace importado não encontrado neste projeto.',
    en: 'Imported workspace not found in this project.',
  },
  {
    key: 'errors.worktrees.theImportedRevisionHasNoValidCommit',
    source: 'A revisão importada não possui um commit válido.',
    en: 'The imported revision has no valid commit.',
  },
  {
    key: 'errors.worktrees.theImportedRepositoryDoesNotBelongTo',
    source: 'O repositório importado não pertence ao projeto.',
    en: 'The imported repository does not belong to the project.',
  },
  {
    key: 'errors.worktrees.theLocalWorktreeHasAdvancedToAnother',
    source: 'O worktree local avançou para outra revisão. Seus arquivos foram preservados.',
    en: 'The local worktree has advanced to another revision. Your files were preserved.',
  },
  {
    key: 'errors.worktrees.noGitCheckoutFoundFor',
    source: 'Nenhum checkout Git encontrado para {0}.',
    en: 'No Git checkout found for {0}.',
  },
  {
    key: 'errors.worktrees.taskNotFound',
    source: 'Task não encontrada.',
    en: 'Task not found.',
  },
  {
    key: 'errors.worktrees.theItemDoesNotBelongToA',
    source: 'O item não pertence a um projeto.',
    en: 'The item does not belong to a project.',
  },
  {
    key: 'errors.worktrees.theRepositoryDoesNotBelongToThe',
    source: 'O repositório não pertence ao projeto.',
    en: 'The repository does not belong to the project.',
  },
  {
    key: 'errors.worktrees.branchIsAlreadyOpenInAnotherWorktree',
    source: 'A branch "{0}" já está aberta em outro worktree: {1}',
    en: 'Branch "{0}" is already open in another worktree: {1}',
  },
  {
    key: 'errors.worktrees.theManagedPathAlreadyBelongsToBranch',
    source: 'O caminho gerenciado já pertence à branch {0}.',
    en: 'The managed path already belongs to branch {0}.',
  },
  {
    key: 'errors.worktrees.aBranchNamedAlreadyExistsInThis',
    source: 'Já existe uma branch chamada "{0}" neste repositório. Escolha outro nome.',
    en: 'A branch named "{0}" already exists in this repository. Choose another name.',
  },
  {
    key: 'errors.worktrees.couldNotCreateTheWorktree',
    source: 'Não foi possível criar o worktree: {0}',
    en: 'Could not create the worktree: {0}',
  },
  {
    key: 'errors.worktrees.couldNotCreateTheWorktree.2',
    source: 'Não foi possível criar o worktree.',
    en: 'Could not create the worktree.',
  },
  {
    key: 'errors.worktrees.theWorktreeWasCreatedButCouldNot',
    source: 'O worktree foi criado, mas não pôde ser descoberto.',
    en: 'The worktree was created but could not be discovered.',
  },
  {
    key: 'errors.worktrees.invalidBranchNameForTheNewWorktree',
    source: 'Nome de branch inválido para o novo worktree.',
    en: 'Invalid branch name for the new worktree.',
  },
  {
    key: 'errors.worktrees.theBranchIsAlreadyOpenInAnother',
    source: 'A branch já está aberta em outro worktree: {0}',
    en: 'The branch is already open in another worktree: {0}',
  },
  {
    key: 'errors.worktrees.noCheckoutAvailableFor',
    source: 'Nenhum checkout disponível para {0}.',
    en: 'No checkout available for {0}.',
  },
  {
    key: 'errors.worktrees.theWorktreeIsNotAManagedOrphan',
    source: 'A worktree não é uma órfã gerenciada deste projeto.',
    en: 'The worktree is not a managed orphan of this project.',
  },
  {
    key: 'errors.worktrees.theSelectedRepositoryDoesNotBelongTo',
    source: 'O repositório selecionado não pertence ao workspace.',
    en: 'The selected repository does not belong to the workspace.',
  },
  {
    key: 'errors.worktrees.theWorkspaceBundleAlreadyContainsAnIncompatible',
    source: 'O bundle de workspace já contém um caminho incompatível: {0}',
    en: 'The workspace bundle already contains an incompatible path: {0}',
  },
  {
    key: 'errors.worktrees.theTerminalCheckoutDoesNotBelongTo',
    source: 'O checkout do terminal não pertence ao repositório selecionado.',
    en: 'The terminal checkout does not belong to the selected repository.',
  },
  {
    key: 'errors.worktrees.specifyTheTerminalCheckoutForProjectsWith',
    source: 'Informe o checkout do terminal para projetos com múltiplos repositórios.',
    en: 'Specify the terminal checkout for projects with multiple repositories.',
  },
  {
    key: 'errors.worktrees.theTerminalCheckoutIsOutsideTheProject',
    source: 'O checkout do terminal está fora da pasta do projeto.',
    en: 'The terminal checkout is outside the project folder.',
  },
  {
    key: 'errors.worktrees.theTerminalCheckoutIsNotAGit',
    source: 'O checkout do terminal não é um worktree Git registrado neste projeto.',
    en: 'The terminal checkout is not a Git worktree registered in this project.',
  },
  {
    key: 'errors.worktrees.selectACheckoutworktreeForEachRepositoryIn',
    source: 'Selecione um checkout/worktree para cada repositório do projeto.',
    en: 'Select a checkout/worktree for each repository in the project.',
  },
  {
    key: 'errors.worktrees.theSelectionContainsARepositoryOutsideThe',
    source: 'A seleção contém um repositório fora do projeto.',
    en: 'The selection contains a repository outside the project.',
  },
  {
    key: 'errors.worktrees.theSelectionContainsADirectoryThatIs',
    source: 'A seleção contém um diretório que não é um worktree registrado.',
    en: 'The selection contains a directory that is not a registered worktree.',
  },
  {
    key: 'errors.worktrees.theDefaultProjectHasNoGitRepositories',
    source: 'O projeto Default não possui repositórios Git próprios.',
    en: 'The Default project has no Git repositories of its own.',
  },
  {
    key: 'errors.worktrees.theProjectHasNoGitRepositories',
    source: 'O projeto não possui repositórios Git.',
    en: 'The project has no Git repositories.',
  },
  {
    key: 'errors.worktrees.couldNotListWorktrees',
    source: 'Não foi possível listar os worktrees.',
    en: 'Could not list worktrees.',
  },
  {
    key: 'errors.worktrees.couldNotListBranches',
    source: 'Não foi possível listar as branches.',
    en: 'Could not list branches.',
  },
  {
    key: 'errors.worktrees.baseBranchNotFound',
    source: 'Branch-base não encontrada: {0}',
    en: 'Base branch not found: {0}',
  },
  {
    key: 'errors.worktrees.couldNotRemove',
    source: 'Não foi possível remover {0}: {1}',
    en: 'Could not remove {0}: {1}',
  },
  {
    key: 'errors.helpers.appearanceNotFound',
    source: 'Aparência não encontrada.',
    en: 'Appearance not found.',
  },
  {
    key: 'errors.helpers.theMarketplaceIdentityBelongsToAnotherAppearance',
    source: 'A identidade do Marketplace pertence a outra aparência.',
    en: 'The Marketplace identity belongs to another appearance.',
  },
  {
    key: 'errors.helpers.thisAppearanceIsBuiltInCreateA',
    source: 'Esta aparência é nativa. Crie uma cópia personalizada para editar; a identidade original é protegida.',
    en: 'This appearance is built in. Create a custom copy to edit it; the original identity is protected.',
  },
  {
    key: 'errors.helpers.anAppearanceWithThisNameAlreadyExists',
    source: 'Já existe uma aparência com esse nome.',
    en: 'An appearance with this name already exists.',
  },
  {
    key: 'errors.helpers.thisAppearanceIsBuiltInAndCannot',
    source: 'Esta aparência é nativa e não pode ser removida.',
    en: 'This appearance is built in and cannot be removed.',
  },
  {
    key: 'errors.helpers.theDefaultAppearanceIsUnavailableTheCurrent',
    source: 'A aparência padrão não está disponível. A seleção atual foi preservada.',
    en: 'The default appearance is unavailable. The current selection was preserved.',
  },
  {
    key: 'errors.helpers.couldNotCloneTheRepository',
    source: 'Falha ao clonar repositório.',
    en: 'Could not clone the repository.',
  },
  {
    key: 'errors.helpers.operatingSystemFilesAreNotPartOf',
    source: 'Arquivos do sistema operacional não fazem parte de uma skill',
    en: 'Operating system files are not part of a skill',
  },
  {
    key: 'errors.trpc.cannotDeleteUsedByRemoveTheLinks',
    source: 'Não é possível excluir: usado por {0}{1}. Remova os vínculos antes de tentar novamente.',
    en: 'Cannot delete: used by {0}{1}. Remove the links before trying again.',
  },
  {
    key: 'errors.acps.mappedProviderRemoved',
    source: 'O ACP escolhido no Perfil foi removido. Atualize o mapeamento ACP no Perfil.',
    en: 'The ACP selected in Profile was removed. Update the ACP mapping in Profile.',
  },
] as const;
