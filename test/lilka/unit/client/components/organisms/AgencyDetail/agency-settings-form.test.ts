import { describe, expect, it } from 'bun:test';
import type { AgencyDto } from '@/server/modules/lilka/agencies/inbound/dtos/agency.dtos';
import type { TriggerDto } from '@/server/modules/lilka/triggers/inbound/dtos/trigger.dtos';

describe('agency-settings-form helpers', () => {
  it('creates agency form state from dto', async () => {
    const { createAgencyFormState } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/agency-settings-form.js'
    );

    const agency: AgencyDto = {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Research',
      description: 'Runs research tasks',
      outputPath: '~/out',
      outputFormat: 'json',
      parentAgencyId: null,
      triggerFolder: null,
      enableDirectChat: true,
      parentAgency: { id: '22222222-2222-2222-2222-222222222222', name: 'Parent' },
    };

    expect(createAgencyFormState(agency)).toEqual({
      name: 'Research',
      description: 'Runs research tasks',
      outputPath: '~/out',
      outputFormat: 'json',
      parentAgencyId: '22222222-2222-2222-2222-222222222222',
      triggerFolder: '',
      enableDirectChat: true,
    });
  });

  it('creates trigger form state from trigger dto and falls back to defaults', async () => {
    const { createTriggerFormState, EMPTY_TRIGGER_FORM } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/agency-settings-form.js'
    );

    const trigger: TriggerDto = {
      id: '33333333-3333-3333-3333-333333333333',
      type: 'file-watch',
      agencyId: '11111111-1111-1111-1111-111111111111',
      folderPath: '/tmp/inbox',
      isActive: false,
      watchForAdditions: false,
      watchForModifications: true,
      filePattern: '\\.csv$',
    };

    expect(createTriggerFormState(trigger)).toEqual({
      folderPath: '/tmp/inbox',
      isActive: false,
      watchForAdditions: false,
      watchForModifications: true,
      filePattern: '\\.csv$',
    });

    expect(createTriggerFormState(null)).toEqual(EMPTY_TRIGGER_FORM);
  });

  it('builds update payloads and trigger payloads with empty values normalized', async () => {
    const { buildAgencyUpdateInput, buildTriggerMutationInput, findAgencyTrigger } = await import(
      '@/client/lilka/features/cowork/components/organisms/AgencyDetail/agency-settings-form.js'
    );

    expect(
      buildAgencyUpdateInput('11111111-1111-1111-1111-111111111111', {
        name: 'Research',
        description: 'Runs research tasks',
        outputPath: '~/out',
        outputFormat: 'md',
        parentAgencyId: '',
        triggerFolder: '',
        enableDirectChat: false,
      }),
    ).toEqual({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Research',
      description: 'Runs research tasks',
      outputPath: '~/out',
      outputFormat: 'md',
      parentAgencyId: undefined,
      triggerFolder: undefined,
      enableDirectChat: false,
    });

    expect(
      buildTriggerMutationInput('11111111-1111-1111-1111-111111111111', {
        folderPath: '/tmp/inbox',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
        filePattern: '',
      }),
    ).toEqual({
      type: 'file-watch',
      folderPath: '/tmp/inbox',
      agencyId: '11111111-1111-1111-1111-111111111111',
      isActive: true,
      watchForAdditions: true,
      watchForModifications: false,
      filePattern: undefined,
    });

    const triggers: TriggerDto[] = [
      {
        id: 't1',
        type: 'file-watch',
        agencyId: 'other',
        folderPath: '/tmp/other',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
      },
      {
        id: 't2',
        type: 'file-watch',
        agencyId: '11111111-1111-1111-1111-111111111111',
        folderPath: '/tmp/inbox',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
      },
    ];

    expect(findAgencyTrigger(triggers, '11111111-1111-1111-1111-111111111111')?.id).toBe('t2');
  });
});
