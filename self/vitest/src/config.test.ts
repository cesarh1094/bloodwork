import { expect, it, vi } from 'vitest';
import { basename } from 'node:path';
import { rules } from '#src/shop';
import { rules as same } from '~shop';

it('follows both kinds of alias', () => {
  expect(rules).toBe(same);
});

it('lets a file make its own __dirname and require', async () => {
  const { folder, isStrict, separator } = await import('./paths');
  expect([basename(folder), isStrict, separator]).toEqual(['src', true, '/']);
});

it('loads the setup file', () => {
  expect((globalThis as { ready?: string }).ready).toBe('from the setup file');
});

it('has the environment the config asks for, and the one it sets', () => {
  expect([process.env.SHOP_NAME, process.env.SHOP_COUNTRY]).toEqual(['corner', 'NL']);
});

it('stubs a global here', () => {
  vi.stubGlobal('till', 1);
  expect('till' in globalThis).toBe(true);
});

it('which is gone again here', () => {
  expect('till' in globalThis).toBe(false);
});
