import 'jest';
import { connect } from 'node:net';
import fc from 'fast-check';

expect.extend({
  toBeEven: (value: number) => ({
    pass: value % 2 === 0,
    message: () => `${value} is odd`
  })
});

describe('checks', () => {
  it.each`
    a    | b    | sum
    ${1} | ${2} | ${3}
    ${2} | ${3} | ${5}
  `('$a + $b is $sum', ({ a, b, sum }) => {
    expect(a + b).toBe(sum);
  });

  it('takes matchers of the project', () => {
    expect(2).toBeEven();
    expect(() => expect(3).toBeEven()).toThrow('3 is odd');
    expect({ a: 4 }).toEqual({ a: expect.toBeEven() });
  });

  it('tells undefined from missing only when strict', () => {
    expect({ a: undefined }).toEqual({});
    expect({ a: undefined }).not.toStrictEqual({});
  });

  it.failing('counts checks', () => {
    expect.assertions(2);
    expect(1).toBe(1);
  });

  it('blocks other hosts', async () => {
    const error = await new Promise((done) => {
      connect(80, 'example.com').on('error', done);
    });
    expect(error).toMatchObject({
      message: expect.stringContaining('blocked a connection to example.com')
    });
  });
});

describe('properties', () => {
  const holds = <T>(of: fc.Arbitrary<T>, check: (value: T) => unknown) =>
    fc.assert(fc.property(of, (value) => Boolean(check(value))));

  it('draws values inside their limits', () => {
    holds(fc.string({ minLength: 2, maxLength: 4 }), ({ length }) => length > 1 && length < 5);
    holds(fc.double({ min: -1, max: 1, noNaN: true }), (n) => n >= -1 && n <= 1);
    holds(fc.bigInt({ min: 5n, max: 9n }), (n) => n >= 5n && n <= 9n);
    holds(fc.date(), (day) => !Number.isNaN(day.getTime()));
    holds(fc.uniqueArray(fc.nat(50), { minLength: 3 }), (list) => new Set(list).size === list.length && list.length > 2);
    holds(fc.dictionary(fc.string(), fc.nat()), (all) => typeof all === 'object');
    holds(fc.record({ a: fc.nat(), b: fc.nat() }, { requiredKeys: ['a'] }), (value) => 'a' in value);
    holds(fc.option(fc.nat(3)), (value) => value === null || value < 4);
  });

  it('reaches both sides of a choice', () => {
    const seen = new Set(fc.sample(fc.oneof(fc.constant('a'), fc.constant('b')), 50));
    expect(seen.size).toBe(2);
  });

  it('shrinks a failure to its smallest case', () => {
    expect(() => holds(fc.array(fc.nat(1000)), (list) => list.every((n) => n < 700))).toThrow('[ [ 700 ] ]');
  });

  it('skips cases that do not fit', () => {
    fc.assert(
      fc.property(fc.nat(9), (n) => {
        fc.pre(n !== 0);
        return 9 / n >= 1;
      })
    );
  });

  it('names what it does not support', () => {
    expect(() => fc.emailAddress()).toThrow('does not support fc.emailAddress');
  });
});
