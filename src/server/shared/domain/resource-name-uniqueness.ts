import { BadRequestException, ConflictException } from '@nestjs/common';

export function normalizeResourceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function slugifyResourceSegment(value: string): string {
  const normalized = value
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w\s/-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return normalized || 'item';
}

export function buildProjectScopedResourceName(projectName: string, resourceName: string): string {
  const projectSlug = slugifyResourceSegment(projectName);
  const resourceSlug = slugifyResourceSegment(resourceName.replace(/\//g, '-'));
  return `${projectSlug}/${resourceSlug}`;
}

export function findTakenResource(name: string, resources: Array<{ id: string; name: string }>, excludedId?: string): { id: string; name: string } | undefined {
  const normalizedName = normalizeResourceName(name);
  return resources.find((resource) => resource.id !== excludedId && normalizeResourceName(resource.name) === normalizedName);
}

export function isResourceNameTaken(name: string, resources: Array<{ id: string; name: string }>, excludedId?: string): boolean {
  return findTakenResource(name, resources, excludedId) !== undefined;
}

export function resolveUniqueResourceName(
  desiredName: string,
  resources: Array<{ id: string; name: string }>,
  options?: { projectName?: string; excludedId?: string },
): string {
  const trimmed = desiredName.trim();
  if (!trimmed) return trimmed;
  if (!isResourceNameTaken(trimmed, resources, options?.excludedId)) return trimmed;

  if (options?.projectName) {
    const scoped = buildProjectScopedResourceName(options.projectName, trimmed);
    if (!isResourceNameTaken(scoped, resources, options?.excludedId)) return scoped;
    let index = 2;
    let candidate = `${scoped}-${index}`;
    while (isResourceNameTaken(candidate, resources, options?.excludedId)) {
      index += 1;
      candidate = `${scoped}-${index}`;
    }
    return candidate;
  }

  let index = 2;
  let candidate = `${trimmed} (${index})`;
  while (isResourceNameTaken(candidate, resources, options?.excludedId)) {
    index += 1;
    candidate = `${trimmed} (${index})`;
  }
  return candidate;
}

export function assertUniqueResourceName(resourceLabel: string, name: string, resources: Array<{ id: string; name: string }>, excludedId?: string): void {
  if (!name.trim()) throw new BadRequestException(`${resourceLabel} name must not be blank`);
  const conflicting = findTakenResource(name, resources, excludedId);
  if (conflicting) {
    throw new ConflictException(`${resourceLabel} with name "${name.trim()}" already exists in this project (id: ${conflicting.id})`);
  }
}

export function assertUniqueProjectName(name: string, projects: Array<{ id: string; name: string }>, excludedId?: string): void {
  assertUniqueResourceName('Project', name, projects, excludedId);
}
