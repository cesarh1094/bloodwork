import { createRequire } from 'node:module';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const compare = require('./random-checks.cjs');
const createExpect = require('../helper/vitest-expect.cjs');
const spies = require('../helper/spies.cjs')();

const rounds = Number(process.env.ROUNDS ?? 200000);
const seed = Number(process.env.SEED ?? 1);

it('has the same checks as Vitest', { timeout: 300000 }, () => {
  const ours = createExpect({ root: process.cwd(), runningTest: () => undefined });
  const result = compare({
    theirs: expect,
    ours: ours.expect,
    theirFn: () => vi.fn(),
    ourFn: () => spies.fn(),
    rounds,
    seed,
    only: ['toBeOneOf', 'toHaveBeenCalledExactlyOnceWith', 'toHaveResolvedWith'],
    // Vitest passes expect(null).toContain([]). Failing it is safer.
    skip: (name, received) => name === 'toContain' && (received === null || received === undefined)
  });
  if (compare.report(result, rounds)) {
    throw new Error('Not the same as Vitest');
  }
});
