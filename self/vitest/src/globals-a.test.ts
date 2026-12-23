import { expect, it } from 'vitest';

const here = globalThis as { leftover?: number; fetch?: unknown };

it.each([1, 2])('sees no global of the other file, and leaves one', () => {
  here.leftover = (here.leftover ?? 0) + 1;
  expect(here.leftover).toBeLessThan(3);
  expect(typeof here.fetch).toBe(here.leftover === 1 ? 'function' : 'number');
  here.fetch = 1;
});
