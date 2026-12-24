let state = 1;
const random = () => {
  state = (Math.imul(state, 1103515245) + 12345) >>> 0;
  return (state >>> 8) / 0x1000000;
};
const pick = (list) => list[Math.floor(random() * list.length)];

class Money {
  constructor(cents) {
    this.cents = cents;
  }
}
class Late extends Error {}
const atoms = [
  () => pick([0, -0, 1, 2, 1.5, NaN, Infinity]),
  () => pick(['', 'a', 'ab', 'b', '1']),
  () => pick([true, false]),
  () => null,
  () => undefined,
  () => new Date(pick([0, 1, NaN])),
  () => pick([/a/, /a/g, /b/]),
  () => new (pick([Error, Late]))(pick(['a', 'b'])),
  () => pick([10n, 2n]),
  () => Object(pick([1, 2, 'a'])),
  () => Buffer.from(pick(['a', 'b']))
];
const KEYS = ['a', 'b', 'c'];
function value(depth, expect) {
  const kind = depth ? Math.floor(random() * 12) : 0;
  const inner = () => value(depth - 1, expect);
  const list = () => Array.from({ length: Math.floor(random() * 3) }, inner);
  const record = () =>
    Object.fromEntries(
      KEYS.filter(() => random() < 0.5).map((key) => [key, inner()])
    );
  switch (kind) {
    case 1:
    case 2:
      return list();
    case 3:
    case 4:
    case 5:
      return record();
    case 6:
      return new Set(list());
    case 7:
      return new Map(list().map((item) => [pick(KEYS), item]));
    case 8:
      return Object.assign(new Money(1), record());
    case 9:
      return expect ? loose(depth, expect) : record();
    default:
      return pick(atoms)();
  }
}
function loose(depth, expect) {
  switch (Math.floor(random() * 6)) {
    case 0:
      return expect.any(pick([String, Number, Object, Date, Array, Boolean]));
    case 1:
      return expect.anything();
    case 2:
      return expect.objectContaining({
        [pick(KEYS)]: value(depth - 1, expect)
      });
    case 3:
      return expect.arrayContaining([value(depth - 1, expect)]);
    case 4:
      return expect.stringContaining(pick(['', 'a', 'b']));
    default:
      return expect.stringMatching(pick([/a/, /^b/]));
  }
}
/** Almost the same value: an undefined more or less, or a hole in a list. */
function nudge(target) {
  if (target === null || typeof target !== 'object') {
    return target;
  }
  const deeper = Object.keys(target).filter((key) => target[key] !== null && typeof target[key] === 'object');
  if (deeper.length && random() < 0.5) {
    nudge(target[pick(deeper)]);
  } else if (Array.isArray(target)) {
    pick([
      () => target.push(undefined),
      () => (target.length += 1),
      () => target.pop(),
      () => delete target[0]
    ])();
  } else if (!Buffer.isBuffer(target)) {
    pick([() => (target.b = undefined), () => delete target.a])();
  }
  return target;
}
const outcome = (work) => {
  try {
    work();
    return 'pass';
  } catch (error) {
    return 'fail';
  }
};

const ONE = ['toBe', 'toEqual', 'toStrictEqual', 'toMatchObject', 'toContain', 'toContainEqual'];
const NONE = [
  'toBeNull',
  'toBeUndefined',
  'toBeDefined',
  'toBeTruthy',
  'toBeFalsy'
];
const ORDER = [
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
  'toBeLessThan',
  'toBeLessThanOrEqual'
];

/** Gives two sets of checks the same random values. Returns what they disagree on. */
module.exports = function compare({ theirs, ours, theirFn, ourFn, rounds, seed, only = [], skip = () => false }) {
  state = seed;
  const twice = (make) => {
    const from = state;
    const first = make(theirs);
    state = from;
    return [first, make(ours)];
  };
  const wrong = new Map();
  const tally = {};
  for (let round = 0; round < rounds; round++) {
    const alike = random() < 0.4;
    const from = state;
    const received = value(3);
    if (alike) {
      state = from;
    }
    const nudged = alike && random() < 0.4;
    const [a, b] = twice((expect) => {
      const wanted = value(3, alike ? undefined : expect);
      return [nudged ? nudge(wanted) : wanted];
    });
    const not = random() < 0.3;
    const name = pick([
      ...ONE,
      ...ONE,
      ...NONE,
      ...ORDER,
      ...only,
      'toHaveLength',
      'toHaveProperty',
      'toMatch',
      'toBeInstanceOf',
      'toThrow',
      'toHaveBeenCalledWith',
      'toHaveBeenLastCalledWith',
      'toHaveBeenNthCalledWith',
      'toHaveBeenCalledTimes',
      'toHaveBeenCalled',
      'toHaveReturnedWith',
      'toHaveLastReturnedWith',
      'toHaveReturnedTimes',
      'toBeCloseTo'
    ]);
    if (skip(name, received)) {
      continue;
    }
    let subjects = [received, received];
    let args = [a, b];
    if (NONE.includes(name)) {
      args = [[], []];
    } else if (name === 'toHaveLength') {
      args = [[1], [1]];
    } else if (name === 'toHaveProperty') {
      const path = pick(['a', 'b', 'a.b', ['a', 'c'], 'cents']);
      args =
        random() < 0.5
          ? [[path], [path]]
          : [
              [path, ...a],
              [path, ...b]
            ];
    } else if (name === 'toMatch') {
      const pattern = pick(['a', /b/, '']);
      args = [[pattern], [pattern]];
    } else if (name === 'toBeInstanceOf') {
      const type = pick([Money, Error, Late, Array, Object, Date]);
      args = [[type], [type]];
    } else if (name === 'toThrow') {
      const thrown = pick([new Error('ab'), new Late('b'), undefined]);
      const run = () => {
        if (thrown) {
          throw thrown;
        }
      };
      const wanted = pick([[], ['a'], [/b/], [Late], [Error], [new Error('b')]]);
      subjects = [run, run];
      args = [wanted, wanted];
    } else if (name === 'toBeCloseTo') {
      const digits = pick([[], [0], [3]]);
      const near = pick([1, 1.004, 1.005, 1.4, NaN, Infinity]);
      args = [
        [near, ...digits],
        [near, ...digits]
      ];
    } else if (name.includes('Returned')) {
      subjects = [theirFn(), ourFn()];
      for (const mock of subjects) {
        mock.mockImplementationOnce(() => received);
        mock();
        mock.mockImplementationOnce(() => 1);
        mock();
      }
      if (name === 'toHaveReturnedTimes') {
        const times = pick([1, 2]);
        args = [[times], [times]];
      }
    } else if (name.startsWith('toHaveBeen')) {
      subjects = [theirFn(), ourFn()];
      for (const mock of subjects) {
        mock(received);
        mock(received, 1);
      }
      if (name === 'toHaveBeenCalledTimes') {
        args = [[2], [2]];
      } else if (name === 'toHaveBeenCalled') {
        args = [[], []];
      } else if (name === 'toHaveBeenNthCalledWith') {
        args = [
          [1, ...a],
          [1, ...b]
        ];
      }
    }
    const result = [theirs, ours].map((expect, i) =>
      outcome(() =>
        (not ? expect(subjects[i]).not : expect(subjects[i]))[name](...args[i])
      )
    );
    tally[`${name} ${result[0]}`] = (tally[`${name} ${result[0]}`] ?? 0) + 1;
    if (result[0] !== result[1]) {
      const seen = wrong.get(name) ?? [];
      seen.push([not ? 'not' : '', result.join(' '), received, args[0]]);
      wrong.set(name, seen);
    }
  }
  return { wrong, tally };
};

module.exports.report = ({ wrong }, rounds) => {
  for (const [name, seen] of wrong) {
    console.log(name, seen.length);
    console.dir(seen.slice(0, 3), { depth: 5 });
  }
  const differ = [...wrong.values()].flat().length;
  console.log(`${rounds} random checks, ${differ} differ`);
  return differ;
};
