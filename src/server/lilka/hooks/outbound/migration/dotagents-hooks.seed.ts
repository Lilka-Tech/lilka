import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { HookDotAgentsService } from '../../application/services/hook-dotagents.service';

/**
 * Imports `.agents/hooks/*.yaml` on startup so a cloned or pulled project runs
 * with the hooks committed alongside it. SQLite receives a runtime index; the
 * YAML stays the shareable source of truth.
 */
@Injectable()
export class DotAgentsHooksSeed {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hooks: HookDotAgentsService,
  ) {}

  async runBootstrap(): Promise<void> {
    // The user home is the shared layer: agent-bound bundles and loose YAML that
    // every project sees. It is imported once, before the project scopes.
    const userOwnerId = (await this.dataSource.getRepository(ProjectEntity).find())[0]?.ownerId ?? null;
    try {
      const user = await this.hooks.importUserScope({ userOwnerId });
      if (user.diagnostics.length > 0) console.error(JSON.stringify({ event: 'lilka-dotagents-hooks-invalid', scope: 'user', diagnostics: user.diagnostics }));
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'lilka-dotagents-hooks-import-failed',
          scope: 'user',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
    const projects = await this.dataSource.getRepository(ProjectEntity).find();
    for (const project of projects) {
      try {
        // First run: publish the code-defined defaults to `.agents` once. Later
        // boots only import, so YAML edits and deletions stay authoritative.
        const installed = await this.hooks.exportIfUninitialized(project.id);
        if (installed) console.log(JSON.stringify({ event: 'lilka-dotagents-hooks-installed', projectId: project.id, exported: installed.exported }));
        const result = await this.hooks.importAll(project.id, { userOwnerId: project.ownerId ?? null });
        if (result.diagnostics.length > 0) {
          console.error(
            JSON.stringify({
              event: 'lilka-dotagents-hooks-invalid',
              projectId: project.id,
              diagnostics: result.diagnostics,
            }),
          );
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            event: 'lilka-dotagents-hooks-import-failed',
            projectId: project.id,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
  }
}
