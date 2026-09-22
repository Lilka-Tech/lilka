import { describe, expect, test } from 'bun:test';
import { ClosedArgumentResolverService } from '@/server/lilka/cognitive-runtime/domain/services/closed-argument-resolver.service';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['constant', 'identity', 'project', 'folder', 'choice', 'prior', 'asked'],
  properties: {
    constant: { type: 'integer' },
    defaulted: { type: 'string', default: 'newest' },
    identity: { type: 'string' },
    project: { type: 'string' },
    workspace: { type: 'string' },
    folder: { type: 'string', minLength: 1 },
    choice: { type: 'string', enum: ['open', 'closed'] },
    prior: { type: 'string' },
    asked: { type: 'integer', minimum: 1 },
  },
};

describe('ClosedArgumentResolverService', () => {
  test('resolves trusted generic sources with evidence and schema version', () => {
    const result = new ClosedArgumentResolverService().resolve({
      schema,
      schemaVersion: 'schema-v3',
      system1Only: true,
      bindings: {
        constant: { kind: 'constant', value: 7 },
        defaulted: { kind: 'schema_default' },
        identity: { kind: 'authenticated_identity', claim: 'email' },
        project: { kind: 'active_project', field: 'id' },
        workspace: { kind: 'workspace_context', field: 'root' },
        folder: { kind: 'message_slot', slot: 'folder', validator: 'folder-name' },
        choice: { kind: 'finite_choice', candidateIds: ['open', 'closed'], selectedId: 'open' },
        prior: { kind: 'prior_result', observationId: 'obs-1', jsonPath: '$.ticket.key' },
        asked: { kind: 'user_input', schema: { type: 'integer', minimum: 1 } },
      },
      context: {
        authenticatedIdentity: { email: 'user@example.com' },
        activeProject: { id: 'project-1' },
        workspaceContext: { root: '/workspace' },
        messageSlots: { folder: { value: 'src', evidence: 'exact phrase: src' } },
        priorResults: { 'obs-1': { ticket: { key: 'LILKA-42' } } },
        userInput: { asked: 5 },
      },
    });

    expect(Object.fromEntries(Object.entries(result.resolvedArguments).map(([name, argument]) => [name, argument.value]))).toEqual({
      constant: 7,
      defaulted: 'newest',
      identity: 'user@example.com',
      project: 'project-1',
      workspace: '/workspace',
      folder: 'src',
      choice: 'open',
      prior: 'LILKA-42',
      asked: 5,
    });
    expect(result.resolvedArguments.folder).toEqual({
      value: 'src',
      source: 'message_slot',
      provenance: { sourceId: 'folder', version: 'schema-v3', evidence: ['exact phrase: src', 'validator:folder-name'] },
      validatedAgainst: 'schema-v3#/properties/folder',
    });
    expect(
      Object.entries(result.resolvedArguments).map(([name, arg]) => [
        name,
        arg.value,
        arg.source,
        arg.provenance.sourceId,
        arg.provenance.version,
        arg.provenance.evidence ?? [],
        arg.validatedAgainst,
      ]),
    ).toEqual([
      ['constant', 7, 'constant', 'constant:constant', 'schema-v3', [], 'schema-v3#/properties/constant'],
      ['defaulted', 'newest', 'schema_default', 'schema:defaulted:default', 'schema-v3', [], 'schema-v3#/properties/defaulted'],
      ['identity', 'user@example.com', 'authenticated_identity', 'identity:email', 'schema-v3', [], 'schema-v3#/properties/identity'],
      ['project', 'project-1', 'active_project', 'project:id', 'schema-v3', [], 'schema-v3#/properties/project'],
      ['workspace', '/workspace', 'workspace_context', 'workspace:root', 'schema-v3', [], 'schema-v3#/properties/workspace'],
      ['folder', 'src', 'message_slot', 'folder', 'schema-v3', ['exact phrase: src', 'validator:folder-name'], 'schema-v3#/properties/folder'],
      ['choice', 'open', 'finite_choice', 'candidate:open', 'schema-v3', [], 'schema-v3#/properties/choice'],
      ['prior', 'LILKA-42', 'prior_result', 'obs-1', 'schema-v3', ['jsonPath:$.ticket.key'], 'schema-v3#/properties/prior'],
      ['asked', 5, 'user_input', 'user_input:asked', 'schema-v3', [], 'schema-v3#/properties/asked'],
    ]);
    expect(result.inputRequests).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  test('turns unresolved required fields into typed input requests', () => {
    const result = new ClosedArgumentResolverService().resolve({
      schema: { type: 'object', required: ['query'], properties: { query: { type: 'string', minLength: 1 } } },
      schemaVersion: 'schema-v1',
      system1Only: true,
      bindings: {},
      context: {},
    });

    expect(result.resolvedArguments).toEqual({});
    expect(result.inputRequests).toEqual([{ name: 'query', required: true, schema: { type: 'string', minLength: 1 }, reason: 'required_argument_unresolved' }]);
    expect(result.errors).toEqual([]);
  });

  test('rejects generative sources, surplus user fields and invented finite values', () => {
    const resolver = new ClosedArgumentResolverService();
    const result = resolver.resolve({
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['query', 'status'],
        properties: { query: { type: 'string' }, status: { enum: ['open', 'closed'] } },
      },
      schemaVersion: 'schema-v2',
      system1Only: true,
      bindings: {
        query: { kind: 'generative', operation: 'generation' },
        status: { kind: 'finite_choice', candidateIds: ['open', 'closed'], selectedId: 'invented' },
      },
      context: { userInput: { surplus: 'not declared' } },
    });

    expect(result.resolvedArguments).toEqual({});
    expect(result.errors).toEqual([
      { field: 'query', code: 'generative_source_forbidden', message: 'Generative argument sources are forbidden for System 1 Only' },
      { field: 'status', code: 'finite_choice_unknown', message: 'Selected value is not an authorized finite candidate' },
      { field: 'surplus', code: 'surplus_user_input', message: 'User input field is not declared by the capability schema' },
    ]);
  });

  test('rejects invalid typed values and missing prior-result paths', () => {
    const result = new ClosedArgumentResolverService().resolve({
      schema: {
        type: 'object',
        required: ['count', 'ticket'],
        properties: { count: { type: 'integer', minimum: 1 }, ticket: { type: 'string' } },
      },
      schemaVersion: 'schema-v4',
      system1Only: true,
      bindings: {
        count: { kind: 'constant', value: 0 },
        ticket: { kind: 'prior_result', observationId: 'obs-1', jsonPath: '$.missing.key' },
      },
      context: { priorResults: { 'obs-1': { ticket: { key: 'LILKA-42' } } } },
    });

    expect(result.resolvedArguments).toEqual({});
    expect(result.errors.map((error) => error.code)).toEqual(['schema_validation_failed', 'prior_result_path_missing']);
  });
});
