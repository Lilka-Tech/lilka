import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { OPTIONAL_DEPS_METADATA } from '@nestjs/common/constants';
import { ComputerUseToolsProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools';

it('does not require a String provider to bootstrap the default computer-use tools', () => {
  expect(Reflect.getMetadata(OPTIONAL_DEPS_METADATA, ComputerUseToolsProvider)).toContain(3);
});
