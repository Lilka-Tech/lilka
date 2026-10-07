import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { nativeMemoryPathProblem } from '@/server/shared/helpers/native-memory-path.helper';
import { MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
export const memoryDigest = (body: string) => createHash('sha256').update(body).digest('hex');
export function nativeMemoryPath(path: string): string {
  const problem = nativeMemoryPathProblem(path);
  if (problem) throw new BadRequestException(problem);
  return path;
}
export function nativeMemoryScope(input: ResolveMemoryStoreInput): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(input.scope.id)) throw new BadRequestException('Invalid memory scope identity');
  if (input.scope.type === MemoryStoreScopeType.PROJECT && input.project?.id !== input.scope.id)
    throw new BadRequestException('Project does not match memory scope');
  return `${input.scope.type}:${input.scope.id}`;
}
