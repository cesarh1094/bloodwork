import { afterEach, describe, expect, it, vi } from 'vitest';

/** Every test here must fail. `checks/same-vitest.cjs` runs this file; `bloodwork.json` leaves it out. */
describe('must fail', () => {
  afterEach(() => vi.useRealTimers());

  it('a wrong value', () => expect(1).toBe(2));
  it('a soft check, after the rest ran', () => {
    expect.soft(1).toBe(2);
    expect(1).toBe(1);
  });
  it('a rejection nobody awaited', () => {
    void expect(Promise.resolve(1)).resolves.toBe(2);
  });
  it('a check that never ran', () => {
    expect.hasAssertions();
  });
  it('too few checks', () => {
    expect.assertions(2);
    expect(1).toBe(1);
  });
  it.fails('a passing test marked as failing', () => expect(1).toBe(1));
  it('a slow test', { timeout: 20 }, () => new Promise((done) => setTimeout(done, 200)));
  it('done is not a callback', ((done: () => void) => done()) as never);
  it('a poll nobody awaited', () => {
    void expect.poll(() => 1).toBe(1);
  });
  it('a finisher that throws', ({ onTestFinished }) => {
    onTestFinished(() => {
      throw new Error('late');
    });
  });
  it('one bad run of three', { repeats: 2 }, ({ task }) => {
    const seen = task as unknown as { runs?: number };
    seen.runs = (seen.runs ?? 0) + 1;
    expect(seen.runs).not.toBe(2);
  });
  it('a wrong inline snapshot', () => expect({ a: 1 }).toMatchInlineSnapshot(`"other"`));
  it('a missing word in a message', () => expect(() => { throw new Error('a'); }).toThrow('b'));
  it('expect.unreachable', () => expect.unreachable('here'));
  it('undefined is not a missing argument', () => {
    const spy = vi.fn();
    spy(1, undefined);
    expect(spy).toHaveBeenCalledWith(1);
  });
  it('a chai check', () => expect([1]).to.deep.equal([2]));
  it('another copy of an error', () => expect(new Error('a')).toEqual(new Error('b')));
});

describe('hooks that fail', () => {
  afterEach(() => {
    throw new Error('after');
  });
  it('fail their test', () => expect(1).toBe(1));
});
