import { assertType, describe, expect, expectTypeOf, it, vi } from 'vitest';

expect.extend({
  toBeEven(value: number) {
    return { pass: value % 2 === 0, message: () => `${value} is ${this.isNot ? '' : 'not '}even` };
  }
});
type Own = { toBeEven(): unknown };

describe('expect', () => {
  it('compares errors by more than their message', () => {
    expect(new Error('a')).toEqual(new Error('a'));
    expect(new TypeError('a')).not.toEqual(new Error('a'));
    expect(new Error('a', { cause: 1 })).not.toEqual(new Error('a', { cause: 2 }));
    expect(() => {
      throw Object.assign(new Error('a'), { code: 1 });
    }).not.toThrow(Object.assign(new Error('a'), { code: 2 }));
    expect(() => {
      throw { code: 1 };
    }).toThrow({ code: 1 });
  });

  it('knows the extra checks', () => {
    expect(3).toSatisfy((n: number) => n > 2);
    expect(3).toBeOneOf([1, 2, 3]);
    expect('a').toBeTypeOf('string');
    expect(null).toBeNullable();
    expect({ a: 'x' }).toEqual({ a: expect.toBeOneOf(['x', 'y']) });
    expect(new URL('https://a.test/1')).not.toEqual(new URL('https://a.test/2'));
    expect({ a: { b: [1, { c: 2 }] } }).toHaveProperty('a.b[1].c', 2);
    expect({ 'a.b': 1 }).toHaveProperty(['a.b'], 1);
    expect(1, 'with a message').toBe(1);
    expect([1, 2]).toEqual(expect.arrayContaining([2]));
    expect({ a: 1, b: 2 }).toEqual(expect.not.objectContaining({ c: 1 }));
  });

  it('reads like chai too', () => {
    expect({ a: 1 }).to.deep.equal({ a: 1 });
    expect('abc').to.be.a('string').and.include('b');
    expect([1, 2, 3]).to.have.length(3);
    expect([1, 2, 3]).to.have.lengthOf.above(2);
    expect({ a: 1, b: 2 }).to.have.property('a').that.equals(1);
    expect({ a: 1, b: 2 }).to.have.all.keys('a', 'b');
    expect(null).to.be.null;
    expect([]).to.be.empty;
    expect(5).to.be.within(1, 9);
    expect(true).to.not.be.false;
    expect([{ a: 1 }]).to.deep.include({ a: 1 });
    expect([2, 1]).to.have.members([1, 2]);
    expect(() => {
      throw new Error('loud');
    }).to.throw('loud');
    const spy = vi.fn();
    spy(1);
    expect(spy).to.have.been.calledWith(1);
    expect(spy).to.have.been.calledOnce;
  });

  it('takes checks of your own', () => {
    (expect(2) as unknown as Own).toBeEven();
    (expect(3).not as unknown as Own).toBeEven();
    expect([2]).toEqual([(expect as unknown as Own).toBeEven()]);
    expect(() => (expect(3) as unknown as Own).toBeEven()).toThrow('3 is not even');
  });

  it('asks again with poll', async () => {
    let n = 0;
    await expect.poll(() => (n += 1), { interval: 1 }).toBeGreaterThan(3);
    expect(n).toBe(4);
    await expect(expect.poll(() => 1, { interval: 1, timeout: 5 }).toBe(2)).rejects.toThrow();
  });

  it('counts its checks', () => {
    expect.assertions(2);
    expect(1).toBe(1);
    expect(expect.getState().assertionCalls).toBe(1);
  });

  it('checks types without running them', () => {
    expectTypeOf({ a: 1 }).toEqualTypeOf<{ a: number }>();
    expectTypeOf(vi.fn).returns.not.toBeAny();
    assertType<number>(1);
  });
});

describe('snapshots', () => {
  class Box {
    size = 2;
  }
  it('written in the test', () => {
    expect({ b: [1, 'two'], a: new Box(), f: () => 1 }).toMatchInlineSnapshot(`
      {
        "a": Box {
          "size": 2,
        },
        "b": [
          1,
          "two",
        ],
        "f": [Function],
      }
    `);
    expect('a `quoted` word').toMatchInlineSnapshot(`"a \`quoted\` word"`);
    expect(new Map([[1, new Set(['a'])]])).toMatchInlineSnapshot(`
      Map {
        1 => Set {
          "a",
        },
      }
    `);
    expect([, 1]).toMatchInlineSnapshot(`
      [
        ,
        1,
      ]
    `);
    expect(() => {
      throw new TypeError('no');
    }).toThrowErrorMatchingInlineSnapshot(`[TypeError: no]`);
    expect({ id: 7, name: 'x' }).toMatchInlineSnapshot({ id: expect.any(Number) }, `
      {
        "id": Any<Number>,
        "name": "x",
      }
    `);
  });

  it('kept in a file', () => {
    expect({ when: new Date(0), re: /a.b/ }).toMatchSnapshot();
    expect([undefined, null, -0, 5n]).toMatchSnapshot('odd values');
    expect('plain').toMatchSnapshot();
  });
});
