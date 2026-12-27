import { fc, test as withProp } from '@fast-check/vitest';
import { beforeEach, describe, expect, it } from 'vitest';

const smallest = (property: () => unknown) => {
  try {
    property();
  } catch (error) {
    return String(error).split('\n')[0];
  }
  return 'passed';
};

describe('values that depend on another value', () => {
  const lists = fc
    .nat({ max: 20 })
    .chain((size) => fc.array(fc.integer({ min: -size, max: size }), { minLength: size, maxLength: size }));

  it('fit it', () => {
    fc.assert(fc.property(lists, (list) => list.every((value) => Math.abs(value) <= list.length)));
  });

  it('are spread', () => {
    const values = fc.sample(fc.constant(0).chain(() => fc.integer({ min: -2, max: 2 })), 200);
    expect([...new Set(values)].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    const wide = fc.sample(fc.constant(0).chain(() => fc.maxSafeInteger()), 200);
    expect(wide.every(Number.isSafeInteger)).toBe(true);
    expect(wide.some((value) => value > 1e15) && wide.some((value) => value < -1e15)).toBe(true);
  });

  it('get smaller when they fail', () => {
    expect(smallest(() => fc.assert(fc.property(lists, (list) => list.length < 3)))).toContain('[ [ 0, 0, 0 ] ]');
  });
});

it('a filter or a unique list leaves the next value whole', () => {
  const odd = fc.oneof(fc.string(), fc.nat()).filter((value) => value !== '');
  const few = fc.uniqueArray(fc.array(fc.nat({ max: 9 })), { maxLength: 3, selector: (list) => list.length });
  fc.assert(
    fc.property(odd, few, fc.integer({ min: -3, max: 3 }), (value, lists, next) => {
      expect(value).not.toBe('');
      expect(lists.flat().every((digit) => digit >= 0 && digit <= 9)).toBe(true);
      expect(Math.abs(next)).toBeLessThanOrEqual(3);
    })
  );
});

it('made functions keep their answers', () => {
  fc.assert(fc.property(fc.func(fc.integer()), fc.anything(), (work, value) => Object.is(work(value), work(value))));
  const answers = fc.sample(fc.func(fc.nat(1000)), 20).map((work) => new Set([1, 2, 3].map((value) => work(value))).size);
  expect(Math.max(...answers)).toBeGreaterThan(1);
});

describe('prop', () => {
  let calls = 0;
  let cases = 0;
  beforeEach(() => {
    calls = 0;
  });

  withProp.prop([fc.integer()], { numRuns: 30 })('runs the hooks for each case', () => {
    calls += 1;
    cases += 1;
    expect(calls).toBe(1);
  });
  it('ran every case', () => {
    expect(cases).toBe(30);
  });
  withProp.prop({ a: fc.integer(), b: fc.string() })('takes names', ({ a, b }) => {
    expect([typeof a, typeof b]).toEqual(['number', 'string']);
  });
  withProp.fails.prop([fc.integer()])('fails when a case does', (value) => {
    expect(value).toBeLessThan(5);
  });
});
