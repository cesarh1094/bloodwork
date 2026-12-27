import * as fc from 'fast-check';
import { example, half, inner, rare, remember, start } from './cases';

const number = fc.integer({ min: 0, max: 1000 });

it('halves', () => {
  fc.assert(fc.property(number, (n) => half(n) * 2 === n || half(n) * 2 === n - 1));
});

it('is nothing below 950', () => {
  fc.assert(fc.property(number, (n) => rare(n) === Math.max(0, n - 950)));
});

it('counts what all cases did together', () => {
  let big = 0;
  let last = 0;
  fc.assert(
    fc.property(number, (n) => {
      big += n > 500 ? 1 : 0;
      last = remember(n);
    })
  );
  expect(last).toBe(big);
});

it('uses the code before its cases too', () => {
  const from = start(5);
  fc.assert(fc.property(number, (n) => n + from > n));
  expect(start(-1)).toBe(0);
});

it('has a property inside a property', () => {
  fc.assert(
    fc.property(number, (n) => {
      fc.assert(fc.property(fc.integer({ min: 0, max: 20 }), (m) => inner(m) <= 10 && inner(m) <= m), { numRuns: 5 });
      return inner(n) <= n;
    }),
    { numRuns: 20 }
  );
});

it('waits for its cases', async () => {
  await fc.assert(
    fc.asyncProperty(number, async (n) => {
      await null;
      expect(rare(n)).toBeGreaterThanOrEqual(0);
    })
  );
});

it('starts with its examples', () => {
  fc.assert(
    fc.property(number, (n) => example(n) === (n === -7 ? 'seven' : 'none')),
    { examples: [[3], [-7]] }
  );
});
