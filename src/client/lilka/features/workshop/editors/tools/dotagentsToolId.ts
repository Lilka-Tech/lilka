export type DotAgentsScope = 'user' | 'project';

export type ParsedDotAgentsToolId = {
  scope: DotAgentsScope;
  packSlug: string | null;
  slug: string;
};

export type ParsedDotAgentsPackId = {
  scope: DotAgentsScope;
  slug: string;
};

const STANDALONE_SEGMENT = '_';

export function encodeDotAgentsToolId(scope: DotAgentsScope, packSlug: string | null | undefined, slug: string): string {
  const packSegment = packSlug && packSlug.trim().length > 0 ? packSlug.trim() : STANDALONE_SEGMENT;
  return `dottool:${scope}:${packSegment}:${slug}`;
}

export function parseDotAgentsToolId(value: string): ParsedDotAgentsToolId | null {
  if (!value.startsWith('dottool:')) return null;
  const parts = value.split(':');
  if (parts.length < 4) return null;
  const scope = parts[1];
  if (scope !== 'user' && scope !== 'project') return null;
  const packSegment = parts[2];
  const slug = parts.slice(3).join(':');
  if (!slug) return null;
  return {
    scope,
    packSlug: packSegment === STANDALONE_SEGMENT ? null : packSegment,
    slug,
  };
}

export function encodeDotAgentsPackId(scope: DotAgentsScope, slug: string): string {
  return `dotpack:${scope}:${slug}`;
}

export function parseDotAgentsPackId(value: string): ParsedDotAgentsPackId | null {
  if (!value.startsWith('dotpack:')) return null;
  const parts = value.split(':');
  if (parts.length < 3) return null;
  const scope = parts[1];
  if (scope !== 'user' && scope !== 'project') return null;
  const slug = parts.slice(2).join(':');
  if (!slug) return null;
  return { scope, slug };
}
