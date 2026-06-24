import fs from 'node:fs';
import path from 'node:path';

const root = '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/prompts';

const files = {
  'prompts.module.ts': `import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { PromptEntity } from './domain/entities/prompt.entity';
import { PromptVersionEntity } from './domain/entities/prompt-version.entity';
import { PromptRepository } from './domain/repositories/prompt.repository';
import { PromptVersionRepository } from './domain/repositories/prompt-version.repository';
import { ActivatePromptVersionUseCase } from './domain/use-cases/activate-prompt-version.use-case';
import { CreatePromptVersionUseCase } from './domain/use-cases/create-prompt-version.use-case';
import { CreatePromptUseCase } from './domain/use-cases/create-prompt.use-case';
import { DeletePromptUseCase } from './domain/use-cases/delete-prompt.use-case';
import { ListPromptVersionsUseCase } from './domain/use-cases/list-prompt-versions.use-case';
import { QueryPromptsUseCase } from './domain/use-cases/query-prompts.use-case';
import { UpdatePromptUseCase } from './domain/use-cases/update-prompt.use-case';
import { PromptRouter } from './inbound/routers/prompt.router';
import { PromptVersionAdapter } from './outbound/adapters/prompt-version.adapter';
import { PromptAdapter } from './outbound/adapters/prompt.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([PromptEntity, PromptVersionEntity]), GlobalModule],
  providers: [
    PromptRouter,
    PromptAdapter,
    PromptVersionAdapter,
    { provide: PromptRepository, useExisting: PromptAdapter },
    { provide: PromptVersionRepository, useExisting: PromptVersionAdapter },
    CreatePromptUseCase,
    UpdatePromptUseCase,
    DeletePromptUseCase,
    QueryPromptsUseCase,
    CreatePromptVersionUseCase,
    ActivatePromptVersionUseCase,
    ListPromptVersionsUseCase,
  ],
  exports: [
    PromptRouter,
    PromptRepository,
    PromptVersionRepository,
    QueryPromptsUseCase,
  ],
})
export class PromptsModule {}
`,
  'domain/entities/prompt.entity.ts': `import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('prompts')
export class PromptEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ nullable: true })
  description!: string;

  @Column()
  projectId!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
`,
  'domain/entities/prompt-version.entity.ts': `import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('prompt_versions')
export class PromptVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  promptId!: string;

  @Column({ type: 'integer' })
  version!: number;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'simple-json', nullable: true })
  variables!: { name: string; description?: string }[] | null;

  @Column({ default: false })
  isActive!: boolean;

  @CreateDateColumn()
  createdAt!: Date;
}
`,
  'domain/repositories/prompt.repository.ts': `import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';

@Injectable()
export abstract class PromptRepository {
  abstract create(data: Partial<PromptEntity>): Promise<PromptEntity>;
  abstract findById(id: string): Promise<PromptEntity | null>;
  abstract findByProjectId(projectId: string): Promise<PromptEntity[]>;
  abstract update(id: string, data: Partial<PromptEntity>): Promise<PromptEntity>;
  abstract delete(id: string): Promise<void>;
}
`,
  'domain/repositories/prompt-version.repository.ts': `import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';

@Injectable()
export abstract class PromptVersionRepository {
  abstract create(data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity>;
  abstract findById(id: string): Promise<PromptVersionEntity | null>;
  abstract findByPromptId(promptId: string): Promise<PromptVersionEntity[]>;
  abstract findActiveByPromptId(promptId: string): Promise<PromptVersionEntity | null>;
  abstract update(id: string, data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity>;
  abstract delete(id: string): Promise<void>;
  abstract deleteByPromptId(promptId: string): Promise<void>;
}
`,
  'domain/use-cases/create-prompt.use-case.ts': `import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';
import { CreatePromptVersionUseCase } from './create-prompt-version.use-case';

@Injectable()
export class CreatePromptUseCase {
  constructor(
    private readonly promptRepository: PromptRepository,
    private readonly createPromptVersionUseCase: CreatePromptVersionUseCase,
  ) {}

  async execute(data: { name: string; description?: string; projectId: string; content: string; variables?: { name: string; description?: string }[] }): Promise<PromptEntity> {
    const prompt = await this.promptRepository.create({
      name: data.name,
      description: data.description,
      projectId: data.projectId,
    });

    await this.createPromptVersionUseCase.execute({
      promptId: prompt.id,
      content: data.content,
      variables: data.variables,
      isActive: true,
    });

    return prompt;
  }
}
`,
  'domain/use-cases/update-prompt.use-case.ts': `import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';

@Injectable()
export class UpdatePromptUseCase {
  constructor(private readonly promptRepository: PromptRepository) {}

  async execute(id: string, data: { name?: string; description?: string }): Promise<PromptEntity> {
    return this.promptRepository.update(id, data);
  }
}
`,
  'domain/use-cases/delete-prompt.use-case.ts': `import { Injectable } from '@nestjs/common';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';
import { PromptRepository } from '../repositories/prompt.repository';

@Injectable()
export class DeletePromptUseCase {
  constructor(
    private readonly promptRepository: PromptRepository,
    private readonly promptVersionRepository: PromptVersionRepository,
  ) {}

  async execute(id: string): Promise<void> {
    await this.promptVersionRepository.deleteByPromptId(id);
    await this.promptRepository.delete(id);
  }
}
`,
  'domain/use-cases/query-prompts.use-case.ts': `import { Injectable } from '@nestjs/common';
import type { PromptEntity } from '../entities/prompt.entity';
import { PromptRepository } from '../repositories/prompt.repository';

@Injectable()
export class QueryPromptsUseCase {
  constructor(private readonly promptRepository: PromptRepository) {}

  async execute(projectId: string): Promise<PromptEntity[]> {
    return this.promptRepository.findByProjectId(projectId);
  }
}
`,
  'domain/use-cases/create-prompt-version.use-case.ts': `import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';
import { ActivatePromptVersionUseCase } from './activate-prompt-version.use-case';

@Injectable()
export class CreatePromptVersionUseCase {
  constructor(
    private readonly promptVersionRepository: PromptVersionRepository,
    private readonly activatePromptVersionUseCase: ActivatePromptVersionUseCase,
  ) {}

  async execute(data: { promptId: string; content: string; variables?: { name: string; description?: string }[]; isActive?: boolean }): Promise<PromptVersionEntity> {
    const existingVersions = await this.promptVersionRepository.findByPromptId(data.promptId);
    const maxVersion = existingVersions.reduce((max, v) => Math.max(max, v.version), 0);
    const nextVersion = maxVersion + 1;

    const version = await this.promptVersionRepository.create({
      promptId: data.promptId,
      content: data.content,
      variables: data.variables ?? null,
      version: nextVersion,
      isActive: existingVersions.length === 0 ? true : (data.isActive ?? false),
    });

    if (data.isActive && existingVersions.length > 0) {
      await this.activatePromptVersionUseCase.execute(version.id);
      version.isActive = true;
    }

    return version;
  }
}
`,
  'domain/use-cases/activate-prompt-version.use-case.ts': `import { Injectable } from '@nestjs/common';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';

@Injectable()
export class ActivatePromptVersionUseCase {
  constructor(private readonly promptVersionRepository: PromptVersionRepository) {}

  async execute(versionId: string): Promise<void> {
    const version = await this.promptVersionRepository.findById(versionId);
    if (!version) throw new Error(\`Version \${versionId} not found\`);

    const allVersions = await this.promptVersionRepository.findByPromptId(version.promptId);
    for (const v of allVersions) {
      if (v.id === versionId && !v.isActive) {
        await this.promptVersionRepository.update(v.id, { isActive: true });
      } else if (v.id !== versionId && v.isActive) {
        await this.promptVersionRepository.update(v.id, { isActive: false });
      }
    }
  }
}
`,
  'domain/use-cases/list-prompt-versions.use-case.ts': `import { Injectable } from '@nestjs/common';
import type { PromptVersionEntity } from '../entities/prompt-version.entity';
import { PromptVersionRepository } from '../repositories/prompt-version.repository';

@Injectable()
export class ListPromptVersionsUseCase {
  constructor(private readonly promptVersionRepository: PromptVersionRepository) {}

  async execute(promptId: string): Promise<PromptVersionEntity[]> {
    const versions = await this.promptVersionRepository.findByPromptId(promptId);
    return versions.sort((a, b) => b.version - a.version);
  }
}
`,
  'inbound/dtos/prompt.dto.ts': `import { z } from 'zod';

export const PromptVariableSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
});

export const PromptResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  projectId: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const PromptVersionResponseSchema = z.object({
  id: z.string(),
  promptId: z.string(),
  version: z.number(),
  content: z.string(),
  variables: z.array(PromptVariableSchema).nullable().optional(),
  isActive: z.boolean(),
  createdAt: z.coerce.date(),
});
`,
  'inbound/routers/prompt.router.ts': `import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ActivatePromptVersionUseCase } from '../../domain/use-cases/activate-prompt-version.use-case';
import { CreatePromptVersionUseCase } from '../../domain/use-cases/create-prompt-version.use-case';
import { CreatePromptUseCase } from '../../domain/use-cases/create-prompt.use-case';
import { DeletePromptUseCase } from '../../domain/use-cases/delete-prompt.use-case';
import { ListPromptVersionsUseCase } from '../../domain/use-cases/list-prompt-versions.use-case';
import { QueryPromptsUseCase } from '../../domain/use-cases/query-prompts.use-case';
import { UpdatePromptUseCase } from '../../domain/use-cases/update-prompt.use-case';
import { PromptResponseSchema, PromptVariableSchema, PromptVersionResponseSchema } from '../dtos/prompt.dto';

@Router()
export class PromptRouter {
  constructor(
    private readonly createPrompt: CreatePromptUseCase,
    private readonly updatePrompt: UpdatePromptUseCase,
    private readonly deletePrompt: DeletePromptUseCase,
    private readonly queryPrompts: QueryPromptsUseCase,
    private readonly createPromptVersion: CreatePromptVersionUseCase,
    private readonly activatePromptVersion: ActivatePromptVersionUseCase,
    private readonly listPromptVersions: ListPromptVersionsUseCase,
  ) {}

  @Mutation({
    input: z.object({
      name: z.string(),
      description: z.string().optional(),
      projectId: z.string(),
      content: z.string(),
      variables: z.array(PromptVariableSchema).optional(),
    }),
    output: PromptResponseSchema,
  })
  async createPromptMutation(@Input() input: any) {
    return this.createPrompt.execute(input);
  }

  @Query({
    input: z.object({ projectId: z.string() }),
    output: z.array(PromptResponseSchema),
  })
  async queryPromptsQuery(@Input() input: { projectId: string }) {
    return this.queryPrompts.execute(input.projectId);
  }

  @Mutation({
    input: z.object({
      id: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
    }),
    output: PromptResponseSchema,
  })
  async updatePromptMutation(@Input() input: any) {
    return this.updatePrompt.execute(input.id, input);
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.boolean(),
  })
  async deletePromptMutation(@Input() input: { id: string }) {
    await this.deletePrompt.execute(input.id);
    return true;
  }

  @Mutation({
    input: z.object({
      promptId: z.string(),
      content: z.string(),
      variables: z.array(PromptVariableSchema).optional(),
      isActive: z.boolean().optional(),
    }),
    output: PromptVersionResponseSchema,
  })
  async createPromptVersionMutation(@Input() input: any) {
    return this.createPromptVersion.execute(input);
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.boolean(),
  })
  async activatePromptVersionMutation(@Input() input: { id: string }) {
    await this.activatePromptVersion.execute(input.id);
    return true;
  }

  @Query({
    input: z.object({ promptId: z.string() }),
    output: z.array(PromptVersionResponseSchema),
  })
  async listPromptVersionsQuery(@Input() input: { promptId: string }) {
    return this.listPromptVersions.execute(input.promptId);
  }
}
`,
  'outbound/adapters/prompt.adapter.ts': `import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromptEntity } from '../../domain/entities/prompt.entity';
import { PromptRepository } from '../../domain/repositories/prompt.repository';

@Injectable()
export class PromptAdapter extends PromptRepository {
  constructor(
    @InjectRepository(PromptEntity)
    private readonly repository: Repository<PromptEntity>,
  ) {
    super();
  }

  async create(data: Partial<PromptEntity>): Promise<PromptEntity> {
    return this.repository.save(this.repository.create(data));
  }

  async findById(id: string): Promise<PromptEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByProjectId(projectId: string): Promise<PromptEntity[]> {
    return this.repository.find({ where: { projectId } });
  }

  async update(id: string, data: Partial<PromptEntity>): Promise<PromptEntity> {
    await this.repository.update(id, data);
    return this.findById(id) as Promise<PromptEntity>;
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
  }
}
`,
  'outbound/adapters/prompt-version.adapter.ts': `import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromptVersionEntity } from '../../domain/entities/prompt-version.entity';
import { PromptVersionRepository } from '../../domain/repositories/prompt-version.repository';

@Injectable()
export class PromptVersionAdapter extends PromptVersionRepository {
  constructor(
    @InjectRepository(PromptVersionEntity)
    private readonly repository: Repository<PromptVersionEntity>,
  ) {
    super();
  }

  async create(data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity> {
    return this.repository.save(this.repository.create(data));
  }

  async findById(id: string): Promise<PromptVersionEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByPromptId(promptId: string): Promise<PromptVersionEntity[]> {
    return this.repository.find({ where: { promptId } });
  }

  async findActiveByPromptId(promptId: string): Promise<PromptVersionEntity | null> {
    return this.repository.findOne({ where: { promptId, isActive: true } });
  }

  async update(id: string, data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity> {
    await this.repository.update(id, data);
    return this.findById(id) as Promise<PromptVersionEntity>;
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async deleteByPromptId(promptId: string): Promise<void> {
    await this.repository.delete({ promptId });
  }
}
`,
};

for (const [relativePath, content] of Object.entries(files)) {
  const fullPath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}
console.log('Prompts module created successfully!');
