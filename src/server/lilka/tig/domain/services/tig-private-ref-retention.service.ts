import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigCheckpointEntity } from '../entities/tig-checkpoint.entity';

@Injectable()
export class TigPrivateRefRetentionService {
  constructor(@InjectRepository(TigCheckpointEntity) private readonly checkpoints: Repository<TigCheckpointEntity>) {}

  async pruneUnreferenced(repositoryPath: string): Promise<string[]> {
    const retained = new Set((await this.checkpoints.find()).map((checkpoint) => checkpoint.privateRef));
    const result = await ExecHelper.execFile('git', ['for-each-ref', '--format=%(refname)', 'refs/tig'], { cwd: repositoryPath, timeout: 30_000 });
    if (result.exitCode !== 0) return [];
    const removed: string[] = [];
    for (const ref of result.stdout.split(/\r?\n/).filter(Boolean)) {
      if (retained.has(ref)) continue;
      const deletion = await ExecHelper.execFile('git', ['update-ref', '-d', ref], { cwd: repositoryPath, timeout: 10_000 });
      if (deletion.exitCode === 0) removed.push(ref);
    }
    return removed;
  }
}
