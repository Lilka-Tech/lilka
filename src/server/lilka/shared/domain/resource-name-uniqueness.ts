import { ConflictException } from '@nestjs/common';

export function normalizeResourceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function assertUniqueResourceName(resourceLabel: string, name: string, resources: Array<{ id: string; name: string }>, excludedId?: string): void {
  const normalizedName = normalizeResourceName(name);
  const duplicate = resources.find((resource) => resource.id !== excludedId && normalizeResourceName(resource.name) === normalizedName);
  if (duplicate) throw new ConflictException(`${resourceLabel} with name "${name.trim()}" already exists in this project`);
}
