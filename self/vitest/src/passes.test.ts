import { expect, it, vi } from 'vitest';
import { Animal, rate, rates, twice } from './quiet';

vi.mock('./quiet/rate', async (importOriginal) => {
  await new Promise((done) => {
    setTimeout(done, 5);
  });
  return { ...(await importOriginal<typeof import('./quiet/rate')>()), twice: () => 'mocked' };
});

it('waits for the mock of a file behind an index', () => {
  expect(rate).toBe(5);
  expect(twice(1)).toBe('mocked');
  expect(rates.twice(1)).toBe('mocked');
});

it('loads files that need each other', () => {
  expect(new Animal().friend()).toBeInstanceOf(Animal);
});

it('gives the real one to who asks for it', async () => {
  const actual = await vi.importActual<typeof import('./quiet/rate')>('./quiet/rate');
  expect(actual.twice(2)).toBe(4);
  vi.resetModules();
  expect(Object.keys(await import('./quiet')).sort()).toEqual(['Animal', 'Dog', 'rate', 'rates', 'twice']);
});
