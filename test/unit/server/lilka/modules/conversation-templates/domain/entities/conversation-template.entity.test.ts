import { describe, expect, it } from 'bun:test';
import { ConversationTemplateEntity } from '@/server/lilka/conversation-templates/domain/entities/conversation-template.entity';

describe('ConversationTemplateEntity', () => {
  it('can be instantiated with all properties', () => {
    const entity = new ConversationTemplateEntity();
    entity.id = 'uuid-1' as any;
    entity.projectId = 'project-1';
    entity.name = 'My Template';
    entity.description = 'A description';
    entity.agentId = 'agent-1';
    entity.starterPrompt = 'Hello!';
    entity.createdAt = new Date();
    entity.updatedAt = new Date();

    expect(entity.id).toBe('uuid-1');
    expect(entity.projectId).toBe('project-1');
    expect(entity.name).toBe('My Template');
    expect(entity.description).toBe('A description');
    expect(entity.agentId).toBe('agent-1');
    expect(entity.starterPrompt).toBe('Hello!');
  });

  it('supports nullable description and agentId', () => {
    const entity = new ConversationTemplateEntity();
    entity.description = null;
    entity.agentId = null;

    expect(entity.description).toBeNull();
    expect(entity.agentId).toBeNull();
  });
});
