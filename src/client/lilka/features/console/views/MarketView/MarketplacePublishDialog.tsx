import JSZip from 'jszip';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { buildAgencyPublication, buildAgentPublication, buildSkillPublicationContent } from './marketplace-publication-artifacts';

export interface MarketplacePublishDialogProps {
  initialTheme?: { id: string; name: string; description: string; semver: string };
  onClose: () => void;
  onPublished?: (listingId: string) => void;
}

type ListingType = 'agency' | 'agent' | 'skill' | 'theme' | 'iconTheme' | 'tool' | 'toolPack' | 'plugin' | 'hook';
type VisualPublishMode = 'new' | 'existing';
type AppearanceThemeEntityLike = {
  name: string;
  description?: string | null;
  tokens: Record<string, string>;
  preview?: Record<string, unknown> | null;
  background?: Record<string, unknown> | null;
  ui?: Record<string, unknown> | null;
  editor?: Record<string, unknown> | null;
};
type AppearanceIconEntityLike = {
  name: string;
  description?: string | null;
  definition: Record<string, unknown>;
  assets?: Record<string, string>;
  fallback?: Record<string, unknown> | null;
};

const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const MARKETPLACE_OVERLAY_Z_INDEX = 1200;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 'max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left))',
  overflow: 'auto',
  zIndex: MARKETPLACE_OVERLAY_Z_INDEX,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalStyle: CSSProperties = {
  width: 'min(720px, 100%)',
  maxWidth: 'calc(100vw - 16px)',
  maxHeight: 'calc(100dvh - 16px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  overflow: 'hidden',
  outline: 'none',
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const fieldsetStyle: CSSProperties = {
  border: 0,
  margin: 0,
  padding: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const fieldHelpStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const fieldErrorStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-err)',
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const typeTabsStyle: CSSProperties = {
  display: 'flex',
  gap: 2,
  flexWrap: 'wrap',
  background: 'var(--lk-bg-2)',
  padding: 2,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  alignSelf: 'flex-start',
  minWidth: 0,
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  overflowY: 'auto',
};

const modalHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
};

const modalTitleStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  fontWeight: 600,
  fontSize: 13,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const modalFooterStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
};

const controlStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 44,
};

export function MarketplacePublishDialog({ onClose, onPublished, initialTheme }: MarketplacePublishDialogProps) {
  const dialogRef = useRef<HTMLFormElement>(null);
  const localClient = trpc.useUtils().client;
  const { getAccessToken } = useAuth();
  const [type, setType] = useState<ListingType>(initialTheme ? 'theme' : 'tool');
  const repositories = trpc.marketplaceCatalogRouter.publicationRepositories.useQuery(undefined, { retry: false });
  const [repository, setRepository] = useState('');
  const [packagePath, setPackagePath] = useState('');
  const [pluginFiles, setPluginFiles] = useState<Array<{ path: string; content: string; encoding: 'base64' }>>([]);
  const [publication, setPublication] = useState<{ pullRequestUrl: string | null; artifactUrl: string } | null>(null);
  const [entityId, setEntityId] = useState(initialTheme?.id ?? '');
  const [projectId, setProjectId] = useState('');
  const [priceMinor, setPriceMinor] = useState(0);
  const [licenseCode, setLicenseCode] = useState('MIT');
  const [redistributionAttested, setRedistributionAttested] = useState(false);
  const [semver, setSemver] = useState(initialTheme?.semver ?? '1.0.0');
  const [title, setTitle] = useState(initialTheme?.name ?? '');
  const [description, setDescription] = useState(initialTheme?.description ?? '');
  const [tagsRaw, setTagsRaw] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isPackaging, setIsPackaging] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [visualMode, setVisualMode] = useState<VisualPublishMode>(initialTheme ? 'existing' : 'new');
  const [themeModeHint, setThemeModeHint] = useState<'dark' | 'light'>('dark');
  const [themeBackground, setThemeBackground] = useState('#282a36');
  const [themePanel, setThemePanel] = useState('#303241');
  const [themeForeground, setThemeForeground] = useState('#f8f8f2');
  const [themeAccent, setThemeAccent] = useState('#bd93f9');
  const [themeBorder, setThemeBorder] = useState('#44475a');
  const [folderSvg, setFolderSvg] = useState(DEFAULT_FOLDER_SVG);
  const [fileSvg, setFileSvg] = useState(DEFAULT_FILE_SVG);
  const [typescriptSvg, setTypescriptSvg] = useState(DEFAULT_TYPESCRIPT_SVG);
  const [jsonSvg, setJsonSvg] = useState(DEFAULT_JSON_SVG);
  const themesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery();
  const iconThemesQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const toolCatalog = trpc.customToolRouter.list.useQuery({ projectId }, { enabled: Boolean(projectId) && (type === 'tool' || type === 'toolPack') });
  const hookFilesQuery = trpc.hookConfigurationRouter.listDotAgentsHookFiles.useQuery({ projectId }, { enabled: Boolean(projectId) && type === 'hook' });

  const busy = isPackaging || isPublishing;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    focusFirstDialogControl(dialogRef.current);

    const onKey = (event: KeyboardEvent) => handleDialogKeydown(event, dialogRef.current, busyRef.current, onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const tags = useMemo(
    () =>
      tagsRaw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
    [tagsRaw],
  );

  const handleSubmit = async () => {
    if (busy) return;
    setSubmitAttempted(true);
    setErrorMessage(null);
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const trimmedEntityId = entityId.trim();
    const trimmedSemver = semver.trim();
    const isVisualCreation = (type === 'theme' || type === 'iconTheme') && visualMode === 'new';
    if (!trimmedTitle) return setErrorMessage(uiText('console.enter.the.public.listing.title.c133b7'));
    if (!trimmedDescription) return setErrorMessage(uiText('console.describe.what.this.listing.provides.to.users.who.install.1cbdc2'));
    if (type !== 'plugin' && !isVisualCreation && !trimmedEntityId)
      return setErrorMessage(uiText('console.select.the.to.package.04c3d7', { value0: artifactLabel(type).toLowerCase() }));
    if (!SEMVER_REGEX.test(trimmedSemver)) return setErrorMessage(uiText('console.use.a.version.such.as.1.0.0.or.f8294d'));

    setIsPackaging(true);
    try {
      let artifact: Record<string, unknown> = {};
      let files: Array<{ path: string; content: string; encoding?: 'utf8' | 'base64' }> = [];
      if (type === 'tool' || type === 'toolPack') {
        if (!projectId) throw new Error(uiText('console.select.the.artifact.s.owning.project.de5074'));
        const selected =
          type === 'tool'
            ? toolCatalog.data?.tools.find((item) => item.ref === trimmedEntityId)
            : toolCatalog.data?.packs.find((item) => item.ref === trimmedEntityId);
        if (!selected) throw new Error(uiText('console.the.selected.artifact.was.not.found.in.the.project.181b83'));
        artifact = type === 'tool' ? toolEntityToArtifact(selected as Record<string, unknown>) : (selected as { artifact: Record<string, unknown> }).artifact;
        if (!artifact) throw new Error(uiText('console.the.selected.artifact.has.no.publishable.manifest.67b002'));
        artifact = { ...artifact, version: trimmedSemver };
        if (!redistributionAttested) throw new Error(uiText('console.confirm.that.you.have.permission.to.redistribute.this.artifact.0d6ce9'));
        if (priceMinor > 0) {
          const submission = await publishToolArtifact({
            artifact,
            type,
            priceMinor,
            licenseCode: licenseCode.trim(),
            redistributionAttested,
            support: { title: trimmedTitle, description: trimmedDescription, tags },
            getAccessToken,
          });
          onPublished?.(submission.id);
          onClose();
          return;
        }
      } else if (type === 'skill') {
        const skill = await localClient.skillRouter.querySkillById.query({ id: trimmedEntityId });
        if (!skill) throw new Error(uiText('console.selected.skill.not.found.d484f2'));
        const content = buildSkillPublicationContent(skill.files ?? [], trimmedSemver);
        files = content.files;
        artifact = { manifestVersion: '1.0', ...content };
      } else if (type === 'theme') {
        artifact =
          visualMode === 'new'
            ? await createThemeArtifact()
            : themeEntityToArtifact(requireSelectedTheme(trimmedEntityId) as AppearanceThemeEntityLike, trimmedSemver);
      } else if (type === 'iconTheme') {
        artifact =
          visualMode === 'new'
            ? await createIconThemeArtifact()
            : iconEntityToArtifact(requireSelectedIconTheme(trimmedEntityId) as AppearanceIconEntityLike, trimmedSemver);
      } else if (type === 'agent' || type === 'agency') {
        const tools = await localClient.toolRouter.queryTools.query();
        if (type === 'agent') {
          const agent = await localClient.agentRouter.queryAgentById.query({ id: trimmedEntityId });
          // NOTE(Phase E — Decision Card v2): the Workshop Engine was removed in Phase D; publications
          // now carry only the embedded agent.decisionGraph, so no engine metadata is attached.
          const portable = buildAgentPublication(agent, tools);
          artifact = { manifestVersion: '1.0', entrypoint: { kind: 'agent', name: portable.name }, agent: portable };
        } else {
          const agency = await localClient.agencyRouter.queryAgencyById.query({ id: trimmedEntityId });
          const steps = await localClient.stepRouter.queryStepsByAgency.query(trimmedEntityId);
          const agentIds = [...new Set(steps.flatMap((step) => (step.agentId ? [step.agentId] : [])))];
          const agents = await Promise.all(agentIds.map((id) => localClient.agentRouter.queryAgentById.query({ id })));
          artifact = {
            manifestVersion: '2.0',
            agency: buildAgencyPublication(agency as unknown as Record<string, unknown>, steps as unknown as Array<Record<string, unknown>>, agents),
            agents: agents.map((agent) => buildAgentPublication(agent, tools)),
          };
        }
      } else if (type === 'hook') {
        if (!projectId) throw new Error(uiText('console.select.the.artifact.s.owning.project.de5074'));
        const file = hookFilesQuery.data?.files.find((candidate) => candidate.name === trimmedEntityId);
        if (!file) throw new Error('Select a .agents/hooks YAML file.');
        artifact = { yaml: file.yaml };
      } else if (type === 'plugin') {
        if (!pluginFiles.length) throw new Error(uiText('marketplace.publication.chooseFiles'));
        files = pluginFiles;
      }
      if (!repository) throw new Error(uiText('marketplace.publication.selectRepo'));
      if (type !== 'plugin')
        files = [
          ...files.filter((file) => file.path !== 'package.json'),
          {
            path: 'package.json',
            content:
              JSON.stringify(
                {
                  ...artifact,
                  type,
                  version: trimmedSemver,
                  ...(type === 'tool' || type === 'toolPack' ? {} : { name: trimmedTitle, description: trimmedDescription, semver: trimmedSemver }),
                },
                null,
                2,
              ) + '\n',
          },
        ];
      setIsPublishing(true);
      const result = await localClient.marketplaceCatalogRouter.publishFreePackage.mutate({
        repository,
        path:
          packagePath.trim() ||
          `packages/${type}/${trimmedTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')}/${trimmedSemver}`,
        type,
        name: trimmedTitle,
        description: trimmedDescription,
        version: trimmedSemver,
        tags,
        license: licenseCode.trim(),
        files,
        ...(type === 'plugin'
          ? { pluginFormat: pluginFiles.some((file) => file.path === '.codex-plugin/plugin.json') ? ('codex' as const) : ('claude' as const) }
          : {}),
      });
      setPublication(result);
      onPublished?.(result.catalogEntry.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : uiText('console.failed.to.generate.the.package.snapshot.0b9535'));
    } finally {
      setIsPackaging(false);
      setIsPublishing(false);
    }
  };

  const createThemeArtifact = async () => {
    const artifact = {
      manifestVersion: '1.0' as const,
      type: 'theme' as const,
      name: title.trim(),
      description: description.trim(),
      semver: semver.trim(),
      modeHint: themeModeHint,
      tokens: buildThemeTokens({
        background: themeBackground,
        panel: themePanel,
        foreground: themeForeground,
        accent: themeAccent,
        border: themeBorder,
      }),
      preview: {
        background: themeBackground,
        foreground: themeForeground,
        accent: themeAccent,
      },
    };
    return artifact;
  };

  const createIconThemeArtifact = async () => {
    const artifact = {
      manifestVersion: '1.0' as const,
      type: 'iconTheme' as const,
      name: title.trim(),
      description: description.trim(),
      semver: semver.trim(),
      fileIcons: {},
      folderIcons: {},
      assets: {},
      definition: buildIconThemeDefinition({
        folderSvg,
        fileSvg,
        typescriptSvg,
        jsonSvg,
      }),
      fallback: {
        file: 'File' as const,
        folder: 'Folder' as const,
        folderOpen: 'Folder' as const,
      },
    };
    return artifact;
  };

  const requireSelectedTheme = (id: string) => {
    const theme = ((themesQuery.data ?? []) as Array<Record<string, unknown>>).find((item) => item.id === id);
    if (!theme) throw new Error(uiText('console.selected.theme.not.found.b0d7db'));
    return theme;
  };

  const requireSelectedIconTheme = (id: string) => {
    const iconTheme = ((iconThemesQuery.data ?? []) as Array<Record<string, unknown>>).find((item) => item.id === id);
    if (!iconTheme) throw new Error(uiText('console.selected.icon.theme.not.found.377324'));
    return iconTheme;
  };

  const typeOptions: Array<{ id: ListingType; label: string }> = [
    { id: 'agent', label: uiText('components.agent.354b2d') },
    { id: 'agency', label: uiText('components.agency.0a20ba') },
    { id: 'plugin', label: 'Plugin' },
    { id: 'tool', label: 'Tool' },
    { id: 'toolPack', label: 'Tool pack' },
    { id: 'hook', label: 'Hook (.agents/hooks)' },
    { id: 'skill', label: 'Skill' },
    { id: 'theme', label: uiText('components.theme.6ae1bc') },
    { id: 'iconTheme', label: uiText('console.icons.3cd9b3') },
  ];

  const busyLabel = isPublishing ? uiText('components.publishing.ecbf57') : uiText('components.packaging.ceef77');
  const isVisualCreation = (type === 'theme' || type === 'iconTheme') && visualMode === 'new';
  const trimmedTitle = title.trim();
  const trimmedDescription = description.trim();
  const trimmedEntityId = entityId.trim();
  const trimmedSemver = semver.trim();
  const showTitleError = submitAttempted && !trimmedTitle;
  const showDescriptionError = submitAttempted && !trimmedDescription;
  const showEntityError = submitAttempted && type !== 'plugin' && !isVisualCreation && !trimmedEntityId;
  const showSemverError = submitAttempted && !SEMVER_REGEX.test(trimmedSemver);
  const statusId = errorMessage || busy ? 'marketplace-publish-status' : undefined;
  const describedBy = ['marketplace-publish-description', statusId].filter(Boolean).join(' ');

  const overlay = (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label={uiText('console.close.marketplace.publishing.dialog.75937b')}
        onClick={onClose}
        disabled={busy}
        tabIndex={-1}
        style={backdropButtonStyle}
      />
      <form
        ref={dialogRef}
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marketplace-publish-title"
        aria-describedby={describedBy}
        tabIndex={-1}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div style={modalHeaderStyle}>
          <Icon name="Plus" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="marketplace-publish-title" style={modalTitleStyle}>
              {uiText('components.publish.to.marketplace.2df24a')}
            </div>
            <div id="marketplace-publish-description" style={{ marginTop: 3, ...fieldHelpStyle }}>
              {uiText('console.choose.an.artifact.review.its.public.details.and.submit.55685b')}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('console.close.marketplace.publishing.dialog.75937b')}
            onClick={onClose}
            disabled={busy}
            type="button"
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={modalBodyStyle}>
          <fieldset style={fieldsetStyle} disabled={busy}>
            <legend id="marketplace-publish-type-label" style={labelStyle}>
              {uiText('console.listing.type.682bd0')}
            </legend>
            <div style={typeTabsStyle}>
              {typeOptions.map((opt) => {
                const active = opt.id === type;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setType(opt.id);
                      setEntityId('');
                      setErrorMessage(null);
                    }}
                    aria-pressed={active}
                    aria-label={uiText('console.publish.9d4a38', { value0: opt.label.toLowerCase() })}
                    disabled={busy}
                    style={{
                      alignItems: 'center',
                      display: 'flex',
                      justifyContent: 'center',
                      minHeight: 44,
                      padding: '8px 12px',
                      borderRadius: 4,
                      background: active ? 'var(--lk-panel)' : 'transparent',
                      border: 0,
                      color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      lineHeight: 1.25,
                      textAlign: 'center',
                      cursor: busy ? 'not-allowed' : 'pointer',
                      opacity: busy ? 0.55 : 1,
                      boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                      whiteSpace: 'normal',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {publication ? (
            <InlineStatus tone="success" title={uiText('marketplace.publication.created')}>
              <p>{uiText('marketplace.publication.reviewHelp')}</p>
              {publication.pullRequestUrl && (
                <a href={publication.pullRequestUrl} target="_blank" rel="noreferrer">
                  {uiText('marketplace.publication.viewPr')}
                </a>
              )}
              {' · '}
              <a href={publication.artifactUrl} target="_blank" rel="noreferrer">
                {uiText('marketplace.publication.viewFiles')}
              </a>
            </InlineStatus>
          ) : null}
          {(!(type === 'tool' || type === 'toolPack') || priceMinor === 0) && (
            <fieldset style={fieldsetStyle} disabled={busy || Boolean(publication)}>
              <legend style={labelStyle}>{uiText('marketplace.publication.repository')}</legend>
              <select
                className="lk-select lk-control-compact"
                aria-label={uiText('marketplace.publication.repository')}
                value={repository}
                onChange={(event) => setRepository(event.target.value)}
                style={controlStyle}
              >
                <option value="">{uiText('marketplace.publication.selectRepo')}</option>
                {(repositories.data?.repositories ?? []).map((repo) => (
                  <option key={repo.fullName} value={repo.fullName}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
              <span style={fieldHelpStyle}>{uiText('marketplace.publication.repositoryHelp')}</span>
              {repositories.isError && (
                <InlineStatus tone="error">
                  {uiText('marketplace.publication.githubHelp')} {repositories.error.message}
                </InlineStatus>
              )}
              <label style={fieldStyle}>
                <span>{uiText('marketplace.publication.path')}</span>
                <input
                  value={packagePath}
                  onChange={(event) => setPackagePath(event.target.value)}
                  placeholder={`packages/${type}/name/${semver}`}
                  style={controlStyle}
                />
              </label>
            </fieldset>
          )}
          {(type === 'agent' || type === 'agency') && <InlineStatus compact>{uiText('marketplace.publication.bindingsHelp')}</InlineStatus>}
          <InlineStatus compact>{uiText('console.choose.the.resource.and.version.to.publish.on.the.51d72e')}</InlineStatus>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <fieldset style={{ ...fieldsetStyle, flex: '1 1 260px' }}>
              <legend id="marketplace-publish-artifact-label" style={labelStyle}>
                {artifactLabel(type)} {uiText('components.to.package.58101a')}
              </legend>
              {(type === 'theme' || type === 'iconTheme') && (
                <div style={typeTabsStyle}>
                  {[
                    { id: 'new' as const, label: uiText('console.create.new.02c457') },
                    { id: 'existing' as const, label: uiText('components.existing.1d4cce') },
                  ].map((opt) => {
                    const active = visualMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setVisualMode(opt.id);
                          setEntityId('');
                          setErrorMessage(null);
                        }}
                        aria-pressed={active}
                        aria-label={
                          opt.id === 'new'
                            ? uiText('console.create.new.1e5ff9', { value0: artifactLabel(type).toLowerCase() })
                            : uiText('console.use.existing.f5d832', { value0: artifactLabel(type).toLowerCase() })
                        }
                        disabled={busy}
                        style={{
                          alignItems: 'center',
                          display: 'flex',
                          justifyContent: 'center',
                          minHeight: 44,
                          padding: '8px 12px',
                          borderRadius: 4,
                          background: active ? 'var(--lk-panel)' : 'transparent',
                          border: 0,
                          color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                          fontSize: 11.5,
                          fontWeight: active ? 600 : 500,
                          lineHeight: 1.25,
                          textAlign: 'center',
                          cursor: busy ? 'not-allowed' : 'pointer',
                          opacity: busy ? 0.55 : 1,
                          boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                          whiteSpace: 'normal',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {type === 'theme' && visualMode === 'existing' ? (
                <select
                  className="lk-select lk-control-compact"
                  value={entityId}
                  onChange={(event) => {
                    setEntityId(event.target.value);
                    setErrorMessage(null);
                  }}
                  disabled={busy || themesQuery.isLoading}
                  aria-labelledby="marketplace-publish-artifact-label"
                  aria-describedby={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                  aria-invalid={showEntityError || undefined}
                  required
                  style={controlStyle}
                >
                  <option value="" disabled>
                    {themesQuery.isLoading ? uiText('console.loading.themes.72ac47') : uiText('components.select.a.theme.8d159f')}
                  </option>
                  {((themesQuery.data ?? []) as Array<Record<string, unknown>>).map((theme) => (
                    <option key={readString(theme.id, '')} value={readString(theme.id, '')}>
                      {readString(theme.name, uiText('components.theme.6ae1bc'))}
                    </option>
                  ))}
                </select>
              ) : type === 'iconTheme' && visualMode === 'existing' ? (
                <select
                  className="lk-select lk-control-compact"
                  value={entityId}
                  onChange={(event) => {
                    setEntityId(event.target.value);
                    setErrorMessage(null);
                  }}
                  disabled={busy || iconThemesQuery.isLoading}
                  aria-labelledby="marketplace-publish-artifact-label"
                  aria-describedby={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                  aria-invalid={showEntityError || undefined}
                  required
                  style={controlStyle}
                >
                  <option value="" disabled>
                    {iconThemesQuery.isLoading ? uiText('console.loading.icon.themes.f5334d') : uiText('console.select.an.icon.theme.8450ab')}
                  </option>
                  {((iconThemesQuery.data ?? []) as Array<Record<string, unknown>>).map((iconTheme) => (
                    <option key={readString(iconTheme.id, '')} value={readString(iconTheme.id, '')}>
                      {readString(iconTheme.name, uiText('console.icon.theme.c290a9'))}
                    </option>
                  ))}
                </select>
              ) : type === 'theme' || type === 'iconTheme' ? (
                <div style={fieldHelpStyle}>{uiText('console.fill.in.the.fields.below.to.generate.the.artifact.236726')}</div>
              ) : type === 'plugin' ? (
                <label style={fieldStyle}>
                  <span>{uiText('marketplace.publication.pluginFiles')}</span>
                  <input
                    type="file"
                    multiple
                    {...{ webkitdirectory: '' }}
                    disabled={busy}
                    onChange={async (event) => {
                      const selected = Array.from(event.target.files ?? []);
                      const converted = await Promise.all(
                        selected.map(async (file) => {
                          const bytes = new Uint8Array(await file.arrayBuffer());
                          let binary = '';
                          for (const byte of bytes) binary += String.fromCharCode(byte);
                          return {
                            path: file.webkitRelativePath.split('/').slice(1).join('/') || file.name,
                            content: btoa(binary),
                            encoding: 'base64' as const,
                          };
                        }),
                      );
                      setPluginFiles(converted);
                      setErrorMessage(null);
                    }}
                  />
                  <span>{uiText('marketplace.publication.filesCount', { count: pluginFiles.length })}</span>
                </label>
              ) : type === 'hook' ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <select
                    className="lk-select lk-control-compact"
                    value={projectId}
                    onChange={(event) => {
                      setProjectId(event.target.value);
                      setEntityId('');
                    }}
                    style={controlStyle}
                  >
                    <option value="">{uiText('console.select.a.project.4e671f')}</option>
                    {(projectsQuery.data ?? []).map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="lk-select lk-control-compact"
                    value={entityId}
                    onChange={(event) => setEntityId(event.target.value)}
                    disabled={!projectId || hookFilesQuery.isLoading}
                    style={controlStyle}
                  >
                    <option value="">
                      {hookFilesQuery.isLoading ? uiText('components.loading.bca482') : uiText('console.select.bb8d3f', { value0: '.agents/hooks file' })}
                    </option>
                    {(hookFilesQuery.data?.files ?? []).map((file) => (
                      <option key={file.name} value={file.name}>
                        {file.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : type === 'tool' || type === 'toolPack' ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  <select
                    className="lk-select lk-control-compact"
                    value={projectId}
                    onChange={(event) => {
                      setProjectId(event.target.value);
                      setEntityId('');
                    }}
                    style={controlStyle}
                  >
                    <option value="">{uiText('console.select.a.project.4e671f')}</option>
                    {(projectsQuery.data ?? []).map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="lk-select lk-control-compact"
                    value={entityId}
                    onChange={(event) => setEntityId(event.target.value)}
                    disabled={!projectId || toolCatalog.isLoading}
                    style={controlStyle}
                  >
                    <option value="">
                      {toolCatalog.isLoading
                        ? uiText('components.loading.bca482')
                        : uiText('console.select.bb8d3f', { value0: artifactLabel(type).toLowerCase() })}
                    </option>
                    {(type === 'tool' ? (toolCatalog.data?.tools ?? []) : (toolCatalog.data?.packs ?? [])).map((item) => (
                      <option key={item.ref ?? item.id} value={item.ref ?? ''}>
                        {item.displayName ?? item.name} · {item.version}
                      </option>
                    ))}
                  </select>
                  <label style={fieldStyle}>
                    <span style={labelStyle}>{uiText('console.price.in.cents.0.free.51cb3c')}</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={priceMinor}
                      onChange={(event) => setPriceMinor(Math.max(0, Number(event.target.value) || 0))}
                      style={controlStyle}
                    />
                  </label>
                  <label style={fieldStyle}>
                    <span style={labelStyle}>{uiText('console.license.2bd557')}</span>
                    <input
                      value={licenseCode}
                      onChange={(event) => setLicenseCode(event.target.value)}
                      pattern={String.raw`[A-Za-z0-9.+\-]{1,64}`}
                      placeholder="MIT"
                      required
                      style={controlStyle}
                    />
                    <span style={fieldHelpStyle}>{uiText('components.spdx.identifier.or.proprietary.6caa11')}</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: 'var(--lk-fg-2)' }}>
                    <input type="checkbox" checked={redistributionAttested} onChange={(event) => setRedistributionAttested(event.target.checked)} required />

                    {uiText('console.i.confirm.that.i.have.permission.to.redistribute.this.0e504c')}
                  </label>
                </div>
              ) : (
                <EntityPicker
                  type={type}
                  value={entityId}
                  onChange={(id) => {
                    setEntityId(id);
                    setErrorMessage(null);
                  }}
                  disabled={busy}
                  invalid={showEntityError}
                  labelledBy="marketplace-publish-artifact-label"
                  describedBy={showEntityError ? 'marketplace-publish-entity-error' : 'marketplace-publish-description'}
                />
              )}
              {showEntityError && (
                <div id="marketplace-publish-entity-error" role="alert" style={fieldErrorStyle}>
                  {uiText('components.select.the.8011e6')} {artifactLabel(type).toLowerCase()} {uiText('console.to.be.packaged.a1820e')}
                </div>
              )}
            </fieldset>
            <label style={{ ...fieldStyle, flex: '1 1 130px' }}>
              <span style={labelStyle}>{uiText('console.version.eb428e')}</span>
              <input
                value={semver}
                onChange={(e) => {
                  setSemver(e.target.value);
                  setErrorMessage(null);
                }}
                disabled={busy}
                placeholder="1.0.0"
                inputMode="text"
                aria-describedby={showSemverError ? 'marketplace-publish-semver-error' : 'marketplace-publish-semver-help'}
                aria-invalid={showSemverError || undefined}
                required
                style={{ ...controlStyle, fontFamily: 'var(--lk-ff-mono)' }}
              />
              <span id="marketplace-publish-semver-help" style={fieldHelpStyle}>
                {uiText('console.use.three.dot.separated.numbers.such.as.1.0.2eb5b1')}
              </span>
              {showSemverError && (
                <span id="marketplace-publish-semver-error" role="alert" style={fieldErrorStyle}>
                  {uiText('console.use.a.version.such.as.1.0.0.or.f8294d')}
                </span>
              )}
            </label>
          </div>

          {type === 'theme' && visualMode === 'new' && (
            <fieldset style={fieldsetStyle} disabled={busy}>
              <legend style={labelStyle}>{uiText('components.theme.tokens.4bda34')}</legend>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 96px), 1fr))',
                  gap: 10,
                }}
              >
                <ColorField label={uiText('components.background.159a83')} value={themeBackground} onChange={setThemeBackground} disabled={busy} />
                <ColorField label={uiText('console.panel.78b1d5')} value={themePanel} onChange={setThemePanel} disabled={busy} />
                <ColorField label={uiText('components.text.6eeba6')} value={themeForeground} onChange={setThemeForeground} disabled={busy} />
                <ColorField label={uiText('components.accent.574225')} value={themeAccent} onChange={setThemeAccent} disabled={busy} />
                <ColorField label={uiText('components.border.b903e2')} value={themeBorder} onChange={setThemeBorder} disabled={busy} />
                <label style={fieldStyle}>
                  <span style={labelStyle}>{uiText('components.mode.0efb19')}</span>
                  <select
                    className="lk-select lk-control-compact"
                    value={themeModeHint}
                    onChange={(event) => setThemeModeHint(event.target.value as typeof themeModeHint)}
                    disabled={busy}
                    style={controlStyle}
                  >
                    <option value="dark">{uiText('components.dark.0d7f97')}</option>
                    <option value="light">{uiText('components.light.21f72c')}</option>
                  </select>
                </label>
              </div>
            </fieldset>
          )}

          {type === 'iconTheme' && visualMode === 'new' && (
            <fieldset style={fieldsetStyle} disabled={busy}>
              <legend style={labelStyle}>{uiText('console.icon.theme.svgs.147f33')}</legend>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                  gap: 10,
                }}
              >
                <SvgField label={uiText('components.folder.ea6752')} value={folderSvg} onChange={setFolderSvg} disabled={busy} />
                <SvgField label={uiText('components.file.aaf389')} value={fileSvg} onChange={setFileSvg} disabled={busy} />
                <SvgField label=".ts/.tsx" value={typescriptSvg} onChange={setTypescriptSvg} disabled={busy} />
                <SvgField label=".json" value={jsonSvg} onChange={setJsonSvg} disabled={busy} />
              </div>
            </fieldset>
          )}

          <label style={fieldStyle}>
            <span style={labelStyle}>{uiText('console.public.listing.title.1695a2')}</span>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrorMessage(null);
              }}
              disabled={busy}
              maxLength={200}
              placeholder={type === 'toolPack' ? uiText('console.e.g.reporting.tools.b6b0b5') : uiText('console.e.g.csv.to.json.converter.3271a8')}
              aria-describedby={showTitleError ? 'marketplace-publish-title-error' : 'marketplace-publish-description'}
              aria-invalid={showTitleError || undefined}
              required
              style={controlStyle}
            />
            {showTitleError && (
              <span id="marketplace-publish-title-error" role="alert" style={fieldErrorStyle}>
                {uiText('console.enter.the.public.listing.title.c133b7')}
              </span>
            )}
          </label>

          <label style={fieldStyle}>
            <span style={labelStyle}>{uiText('console.public.description.4c74e2')}</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setErrorMessage(null);
              }}
              disabled={busy}
              placeholder={
                type === 'toolPack'
                  ? uiText('console.e.g.a.set.of.tools.for.preparing.data.76a2d8')
                  : uiText('console.e.g.converts.a.csv.table.to.json.while.cfb1d9')
              }
              aria-describedby={showDescriptionError ? 'marketplace-publish-description-error' : 'marketplace-publish-description'}
              aria-invalid={showDescriptionError || undefined}
              required
              style={{
                ...inputStyle,
                padding: '10px 12px',
                height: 'auto',
                minHeight: 78,
                resize: 'vertical',
                fontSize: 12,
                overflowWrap: 'anywhere',
              }}
            />
            {showDescriptionError && (
              <span id="marketplace-publish-description-error" role="alert" style={fieldErrorStyle}>
                {uiText('console.describe.what.this.listing.provides.to.users.who.install.1cbdc2')}
              </span>
            )}
          </label>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={{ ...fieldStyle, flex: '1 1 220px' }}>
              <span style={labelStyle}>{uiText('console.tags.up.to.10.comma.separated.5ecba5')}</span>
              <input
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                disabled={busy}
                placeholder={uiText('console.research.analysis.sales.e3cedf')}
                aria-describedby="marketplace-publish-tags-help"
                style={controlStyle}
              />
              <span id="marketplace-publish-tags-help" style={fieldHelpStyle}>
                {uiText('console.the.first.ten.valid.tags.will.be.submitted.ed1b77')}
              </span>
            </label>
          </div>

          {busy && (
            <div id="marketplace-publish-status">
              <InlineStatus icon={isPackaging ? 'Box' : 'Market'} compact>
                {isPackaging
                  ? uiText('console.generating.the.local.package.before.publishing.e6fb83')
                  : uiText('console.submitting.the.listing.to.the.marketplace.378e4e')}
              </InlineStatus>
            </div>
          )}
          {!busy && errorMessage && (
            <div id="marketplace-publish-status">
              <InlineStatus tone="error" title={uiText('console.could.not.publish.560595')} compact>
                {errorMessage}
              </InlineStatus>
            </div>
          )}
        </div>

        <div style={modalFooterStyle}>
          <Button size="sm" onClick={onClose} disabled={busy} type="button">
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} disabled={busy || Boolean(publication)} type="submit">
            {busy
              ? busyLabel
              : uiText((type === 'tool' || type === 'toolPack') && priceMinor > 0 ? 'components.publish.listing.055d6f' : 'marketplace.publication.openPr')}
          </Button>
        </div>
      </form>
    </div>
  );
  return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body);
}

/**
 * EntityPicker — native select powered por queries agnostic do tipo. Evita
 * pedir o UUID raw do usuário; para skills (ainda não suportadas no
 * AgentAgencyPicker canônico) usa `skillRouter.querySkills` direto.
 */
function EntityPicker({
  type,
  value,
  onChange,
  disabled = false,
  invalid = false,
  labelledBy,
  describedBy,
}: {
  type: ListingType;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  labelledBy?: string;
  describedBy?: string;
}) {
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, {
    enabled: type === 'agent',
  });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, {
    enabled: type === 'agency',
  });
  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ metadataOnly: true }, { enabled: type === 'skill' });

  const options = (() => {
    if (type === 'agent')
      return ((agentsQuery.data ?? []) as Array<Record<string, unknown>>).map((a) => ({
        id: readString(a.id, ''),
        label: readString(a.name, uiText('console.unnamed.agent.5c3222')),
      }));
    if (type === 'agency')
      return ((agenciesQuery.data ?? []) as Array<Record<string, unknown>>).map((a) => ({
        id: readString(a.id, ''),
        label: readString(a.name, uiText('components.unnamed.agency.11605d')),
      }));
    return ((skillsQuery.data ?? []) as Array<Record<string, unknown>>).map((s) => ({
      id: readString(s.id, ''),
      label: readString(s.name, uiText('console.unnamed.skill.207dd3')),
    }));
  })();

  const isLoading = type === 'agent' ? agentsQuery.isLoading : type === 'agency' ? agenciesQuery.isLoading : skillsQuery.isLoading;
  const artifactName = artifactLabel(type).toLowerCase();

  return (
    <select
      className="lk-select lk-control-compact"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled || isLoading}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      required
      style={{ ...controlStyle, fontFamily: 'var(--lk-ff-mono)' }}
    >
      <option value="" disabled>
        {isLoading
          ? uiText('console.loading.options.2cbf85')
          : options.length === 0
            ? uiText('console.no.available.to.package.5054e8', { value0: artifactName })
            : uiText('console.select.a.b1e843', { value0: artifactName })}
      </option>
      {options.map((opt) => (
        <option key={opt.id} value={opt.id}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function ColorField({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} style={{ ...controlStyle, padding: 4 }} />
    </label>
  );
}

function SvgField({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <label style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      <textarea
        rows={4}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        style={{
          ...inputStyle,
          height: 92,
          padding: 8,
          fontSize: 11,
          fontFamily: 'var(--lk-ff-mono)',
          overflowWrap: 'anywhere',
        }}
      />
    </label>
  );
}

function buildThemeTokens({
  background,
  panel,
  foreground,
  accent,
  border,
}: {
  background: string;
  panel: string;
  foreground: string;
  accent: string;
  border: string;
}) {
  return {
    '--lk-bg': background,
    '--lk-bg-2': mixHex(background, panel, 0.45),
    '--lk-bg-3': panel,
    '--lk-panel': panel,
    '--lk-border': border,
    '--lk-border-strong': mixHex(border, foreground, 0.18),
    '--lk-divider': mixHex(background, border, 0.72),
    '--lk-fg': foreground,
    '--lk-fg-2': mixHex(background, foreground, 0.78),
    '--lk-fg-3': mixHex(background, foreground, 0.58),
    '--lk-fg-4': mixHex(background, foreground, 0.42),
    '--lk-accent': accent,
    '--lk-accent-2': mixHex(accent, foreground, 0.14),
    '--lk-accent-soft': mixHex(background, accent, 0.22),
    '--lk-accent-ring': mixHex(background, accent, 0.34),
    '--lk-ok': '#50fa7b',
    '--lk-ok-soft': mixHex(background, '#50fa7b', 0.18),
    '--lk-run': '#f1fa8c',
    '--lk-run-soft': mixHex(background, '#f1fa8c', 0.18),
    '--lk-err': '#ff5555',
    '--lk-err-soft': mixHex(background, '#ff5555', 0.18),
    '--lk-info': '#8be9fd',
    '--lk-info-soft': mixHex(background, '#8be9fd', 0.18),
  };
}

function buildIconThemeDefinition({
  folderSvg,
  fileSvg,
  typescriptSvg,
  jsonSvg,
}: {
  folderSvg: string;
  fileSvg: string;
  typescriptSvg: string;
  jsonSvg: string;
}) {
  return {
    iconDefinitions: {
      file: { iconPath: toSvgDataUri(fileSvg) },
      folder: { iconPath: toSvgDataUri(folderSvg) },
      folderOpen: { iconPath: toSvgDataUri(folderSvg) },
      typescript: { iconPath: toSvgDataUri(typescriptSvg) },
      json: { iconPath: toSvgDataUri(jsonSvg) },
      markdown: { iconPath: toSvgDataUri(DEFAULT_MARKDOWN_SVG) },
    },
    file: 'file',
    folder: 'folder',
    folderExpanded: 'folderOpen',
    fileExtensions: {
      ts: 'typescript',
      tsx: 'typescript',
      json: 'json',
      md: 'markdown',
      mdx: 'markdown',
    },
    fileNames: {
      'package.json': 'json',
      'tsconfig.json': 'json',
    },
    folderNames: {
      src: 'folder',
      test: 'folder',
      tests: 'folder',
    },
    folderNamesExpanded: {},
    languageIds: {
      typescript: 'typescript',
      typescriptreact: 'typescript',
      json: 'json',
      markdown: 'markdown',
    },
    fonts: [],
  };
}

function themeEntityToArtifact(theme: AppearanceThemeEntityLike, semver: string) {
  return {
    manifestVersion: '1.0' as const,
    type: 'theme' as const,
    name: theme.name,
    description: theme.description ?? undefined,
    semver,
    modeHint: 'dark' as const,
    tokens: theme.tokens,
    background: theme.background ?? undefined,
    ui: theme.ui ?? undefined,
    editor: theme.editor ?? undefined,
    preview: theme.preview ?? undefined,
  };
}

function iconEntityToArtifact(iconTheme: AppearanceIconEntityLike, semver: string) {
  return {
    manifestVersion: '1.0' as const,
    type: 'iconTheme' as const,
    name: iconTheme.name,
    description: iconTheme.description ?? undefined,
    semver,
    fileIcons: {},
    folderIcons: {},
    definition: iconTheme.definition,
    assets: iconTheme.assets ?? {},
    fallback: {
      file: readFallbackIcon(iconTheme.fallback?.file, 'File'),
      folder: readFallbackIcon(iconTheme.fallback?.folder, 'Folder'),
      folderOpen: readFallbackIcon(iconTheme.fallback?.folderOpen, 'Folder'),
    },
  };
}

function readFallbackIcon(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function toSvgDataUri(svg: string): string {
  const trimmed = svg.trim();
  if (!trimmed.startsWith('<svg')) throw new Error(uiText('console.invalid.svg.the.drawing.must.start.with.svg.7a3e04'));
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
}

function mixHex(a: string, b: string, amount: number): string {
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  if (!left || !right) return a;
  const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
  return rgbToHex(mix(left.r, right.r), mix(left.g, right.g), mix(left.b, right.b));
}

function hexToRgb(value: string): { r: number; g: number; b: number } | null {
  const normalized = value.replace('#', '').trim();
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');
}

function focusFirstDialogControl(dialog: HTMLElement | null) {
  window.setTimeout(() => {
    const focusable = getFocusableElements(dialog);
    const firstTaskControl =
      focusable.find((element) => !element.getAttribute('aria-label')?.toLowerCase().startsWith(uiText('components.close.dialog.ae0b45').toLowerCase())) ??
      focusable[0];
    (firstTaskControl ?? dialog)?.focus();
  }, 0);
}

function handleDialogKeydown(event: KeyboardEvent, dialog: HTMLElement | null, busy: boolean, onClose: () => void) {
  if (event.key === 'Escape') {
    if (!busy) onClose();
    return;
  }

  if (event.key !== 'Tab') return;
  const focusable = getFocusableElements(dialog);
  if (focusable.length === 0) {
    event.preventDefault();
    dialog?.focus();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function artifactLabel(type: ListingType): string {
  if (type === 'agency') return uiText('components.agency.0a20ba');
  if (type === 'agent') return uiText('components.agent.354b2d');
  if (type === 'skill') return 'Skill';
  if (type === 'plugin') return 'Plugin';
  if (type === 'theme') return uiText('components.theme.6ae1bc');
  if (type === 'tool') return 'Tool';
  if (type === 'toolPack') return 'Tool pack';
  if (type === 'hook') return 'Hook';
  return uiText('console.icon.theme.c290a9');
}

export function toolEntityToArtifact(tool: Record<string, unknown>) {
  return {
    schemaVersion: 1,
    type: 'tool',
    ref: tool.ref,
    name: tool.displayName ?? tool.name,
    runtimeName: tool.runtimeName,
    description: tool.description,
    version: tool.version,
    inputSchema: tool.parametersSchema,
    outputSchema: tool.outputSchema,
    executor: tool.executor,
    permissions: tool.permissionManifest,
    compatibility: tool.compatibility,
    publisher: null,
    source: { type: 'local' },
  };
}

export async function publishToolArtifact({
  artifact,
  type,
  priceMinor,
  licenseCode,
  redistributionAttested,
  support,
  getAccessToken,
}: {
  artifact: Record<string, unknown>;
  type: 'tool' | 'toolPack';
  priceMinor: number;
  licenseCode: string;
  redistributionAttested: boolean;
  support: { title: string; description: string; tags: string[] };
  getAccessToken: () => Promise<string | null>;
}) {
  if (!SEMVER_REGEX.test(String(artifact.version ?? ''))) throw new Error(uiText('console.the.manifest.must.use.the.same.semantic.version.entered.973691'));
  if (!/^[A-Za-z0-9-.+]{1,64}$/.test(licenseCode)) throw new Error(uiText('console.enter.a.valid.spdx.license.or.proprietary.f3a9df'));
  if (!redistributionAttested) throw new Error(uiText('console.you.must.confirm.redistribution.rights.9ae572'));
  const zip = new JSZip();
  zip.file(type === 'tool' ? 'tool.json' : 'tool-pack.json', JSON.stringify({ artifact }, null, 2), { date: new Date(0) });
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  const archive = Uint8Array.from(bytes).buffer;
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', archive))].map((value) => value.toString(16).padStart(2, '0')).join('');
  const token = await getAccessToken();
  if (!token) throw new Error(uiText('console.sign.in.to.publish.on.the.marketplace.642b35'));
  const tenantId = localStorage.getItem('lilka:active-tenant-id');
  if (!tenantId) throw new Error(uiText('components.select.a.tenant.before.publishing.a291dd'));
  const origin = resolveApiRestOrigin();
  const headers = {
    authorization: `Bearer ${token}`,
    'x-lilka-tenant-id': tenantId,
    'content-type': 'application/json',
    'idempotency-key': `publish:${artifact.ref}:${artifact.version}:${digest}`,
  };
  const response = await fetch(`${origin}/v1/marketplace/submissions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      artifactRef: artifact.ref,
      version: artifact.version,
      digest,
      priceMinor,
      currency: 'USD',
      licenseCode,
      permissions: artifact.permissions,
      support,
      artifactType: type,
      pluginMetadata: { artifactType: type, redistributionAttested },
    }),
  });
  const created = await response.json();
  if (!response.ok) throw new Error(created.message ?? uiText('console.failed.to.create.the.submission.005243'));
  const uploaded = await fetch(created.uploadUrl, {
    method: 'PUT',
    body: archive,
  });
  if (!uploaded.ok) throw new Error(uiText('console.failed.to.upload.the.archive.to.private.storage.ccc541'));
  const confirmed = await fetch(`${origin}/v1/marketplace/submissions/${created.submission.id}/confirm`, { method: 'POST', headers, body: JSON.stringify({}) });
  const submission = await confirmed.json();
  if (!confirmed.ok) throw new Error(submission.message ?? uiText('console.failed.to.validate.the.submission.4e9bb7'));
  if (submission.status === 'rejected') throw new Error(submission.error ?? uiText('console.the.package.failed.validation.review.the.artifact.and.try.ffc873'));
  return submission;
}

const DEFAULT_FOLDER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#bd93f9" d="M6 16a6 6 0 0 1 6-6h15l6 6h19a6 6 0 0 1 6 6v3H6z"/><path fill="#8be9fd" d="M6 24h52v25a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/></svg>`;

const DEFAULT_FILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f8f8f2" d="M16 6h23l9 9v43H16z"/><path fill="#d6d6d0" d="M39 6v11h9"/></svg>`;

const DEFAULT_TYPESCRIPT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#3178c6" d="M8 8h48v48H8z"/><path fill="#fff" d="M18 25h25v6h-9v21h-7V31h-9z"/></svg>`;

const DEFAULT_JSON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#f1fa8c" d="M16 6h24l8 8v44H16z"/><path fill="#282a36" d="M25 42c-4 0-7-3-7-8s3-8 7-8v5c-1 0-2 1-2 3s1 3 2 3zm14 0v-5c1 0 2-1 2-3s-1-3-2-3v-5c4 0 7 3 7 8s-3 8-7 8z"/></svg>`;

const DEFAULT_MARKDOWN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><path fill="#8be9fd" d="M8 12h48v40H8z"/><path fill="#282a36" d="M16 40V24h6l5 6 5-6h6v16h-6v-8l-5 6-5-6v8zm28 0 8-8h-5v-8h-6v8h-5z"/></svg>`;
