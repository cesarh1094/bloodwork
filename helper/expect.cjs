const { inspect } = require('node:util');
const strict = require('./strict.cjs');

const { hasOwnProperty, propertyIsEnumerable, toString } = Object.prototype;
const has = (object, key) => hasOwnProperty.call(object, key);
const tag = (value) => toString.call(value);
const isObject = (value) => value !== null && typeof value === 'object';
const isText = (value) => tag(value) === '[object String]';
const isLoose = (value) =>
  Boolean(value) && typeof value.asymmetricMatch === 'function';

function keysOf(object) {
  const keys = Object.keys(object);
  for (const symbol of Object.getOwnPropertySymbols(object)) {
    if (propertyIsEnumerable.call(object, symbol)) {
      keys.push(symbol);
    }
  }
  return keys;
}

function sameParts(a, b, rules, seen, strictly) {
  const optional = (value) =>
    !strictly && (value === undefined || isLoose(value));
  const keys = new Set(keysOf(a));
  for (const key of keysOf(b)) {
    if (!keys.has(key) && !optional(b[key])) {
      return false;
    }
    keys.add(key);
  }
  for (const key of keys) {
    if (!has(b, key) && !optional(a[key])) {
      return false;
    }
    if (!same(a[key], b[key], rules, seen, strictly)) {
      return false;
    }
  }
  return true;
}

/** Equal as `toEqual` means it: a missing key counts as undefined. */
function same(a, b, rules = [items], seen = [], strictly = false) {
  const [looseA, looseB] = [isLoose(a), isLoose(b)];
  if (looseA !== looseB) {
    return looseA ? a.asymmetricMatch(b, rules) : b.asymmetricMatch(a, rules);
  }
  for (const rule of rules) {
    const decided = rule(a, b, rules, seen, strictly);
    if (decided !== undefined) {
      return decided;
    }
  }
  if (a instanceof Error && b instanceof Error) {
    return a.message === b.message;
  }
  if (Object.is(a, b)) {
    return true;
  }
  if (!isObject(a) || !isObject(b) || tag(a) !== tag(b)) {
    return false;
  }
  switch (tag(a)) {
    case '[object Boolean]':
    case '[object String]':
    case '[object Number]':
      return Object.is(a.valueOf(), b.valueOf());
    case '[object Date]':
      return Number(a) === Number(b);
    case '[object RegExp]':
      return a.source === b.source && a.flags === b.flags;
    default:
  }
  const met = seen.find(([left, right]) => left === a || right === b);
  if (met) {
    return met[0] === a && met[1] === b;
  }
  return sameParts(a, b, rules, [...seen, [a, b]], strictly);
}

/** Sets, maps and other iterables compare by what they yield. */
function items(a, b, rules, seen) {
  const iterable = (value) =>
    isObject(value) && !Array.isArray(value) && Symbol.iterator in value;
  if (!iterable(a) || !iterable(b)) {
    return undefined;
  }
  if (a.constructor !== b.constructor) {
    return false;
  }
  const met = seen.find(([left]) => left === a);
  if (met) {
    return met[1] === b;
  }
  const inner = [...seen, [a, b]];
  const later = [...rules.filter((rule) => rule !== items), items];
  const equal = (x, y) => same(x, y, later, inner);
  if (a.size !== undefined) {
    if (a.size !== b.size) {
      return false;
    }
    if (a instanceof Set) {
      return [...a].every((x) => b.has(x) || [...b].some((y) => equal(x, y)));
    }
    if (a instanceof Map) {
      return [...a].every(
        ([key, value]) =>
          (b.has(key) && equal(value, b.get(key))) ||
          [...b].some(([k, v]) => equal(key, k) && equal(value, v))
      );
    }
  }
  const [listA, listB] = [[...a], [...b]];
  return (
    listA.length === listB.length &&
    listA.every((value, i) => equal(value, listB[i])) &&
    same(Object.entries(a), Object.entries(b))
  );
}

const inherits = (object, key) =>
  isObject(object) &&
  (has(object, key) || inherits(Object.getPrototypeOf(object), key));

/** For `toMatchObject`: only the expected keys count, at every level. */
function subset(object, wanted, _rules, seen) {
  const plain =
    isObject(wanted) &&
    !(wanted instanceof Error) &&
    !Array.isArray(wanted) &&
    !(wanted instanceof Date);
  if (!plain) {
    return undefined;
  }
  if (seen.some(([, right]) => right === wanted)) {
    return same(object, wanted, [items], seen);
  }
  const inner = [...seen, [object, wanted]];
  return keysOf(wanted).every(
    (key) =>
      object !== null &&
      object !== undefined &&
      inherits(Object(object), key) &&
      same(object[key], wanted[key], [items, subset], inner)
  );
}

/** For `toStrictEqual`: the same classes, and no holes where the other list has values. */
const missing = (value) => value === null || value === undefined;
const types = (a, b) =>
  missing(a) || missing(b) || a.constructor === b.constructor
    ? undefined
    : false;
const holes = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  (a.length !== b.length || Object.keys(a).join() !== Object.keys(b).join())
    ? false
    : undefined;

function near(a, b, digits = 2) {
  return a === b || Math.abs(a - b) < 10 ** -digits / 2;
}

const loose = (label, check) => (sample) => ({
  label,
  sample,
  asymmetricMatch: (value, rules) => check(value, sample, rules),
  [inspect.custom]: () => `${label}(${inspect(sample)})`
});
const KINDS = new Map([
  [String, 'string'],
  [Number, 'number'],
  [Function, 'function'],
  [Boolean, 'boolean'],
  [BigInt, 'bigint'],
  [Symbol, 'symbol'],
  [Object, 'object']
]);
const matching = {
  any: loose('Any', (value, kind) =>
    KINDS.has(kind)
      ? // eslint-disable-next-line valid-typeof
        typeof value === KINDS.get(kind) ||
        (kind !== Object && value instanceof kind)
      : value instanceof kind
  ),
  anything: loose('Anything', (value) => value !== null && value !== undefined),
  objectContaining: loose('ObjectContaining', (value, sample) =>
    keysOf(sample).every(
      (key) => inherits(Object(value), key) && same(sample[key], value[key], [])
    )
  ),
  arrayContaining: loose(
    'ArrayContaining',
    (value, sample) =>
      !sample.length ||
      (Array.isArray(value) &&
        sample.every((item) => value.some((other) => same(item, other, []))))
  ),
  stringContaining: loose(
    'StringContaining',
    (value, sample) => isText(value) && value.includes(sample)
  ),
  stringMatching: loose(
    'StringMatching',
    (value, sample) => isText(value) && new RegExp(sample).test(value)
  ),
  closeTo: (wanted, digits) =>
    loose(
      'CloseTo',
      (value) => typeof value === 'number' && near(value, wanted, digits)
    )(wanted)
};
const inverted = Object.fromEntries(
  [
    'objectContaining',
    'arrayContaining',
    'stringContaining',
    'stringMatching',
    'closeTo'
  ].map((name) => [
    name,
    (...args) => {
      const { asymmetricMatch } = matching[name](...args);
      return loose(`not.${name}`, (value) => !asymmetricMatch(value))(args[0]);
    }
  ])
);

function misuse(message) {
  const error = new Error(message);
  error.misuse = true;
  return error;
}
const need = (ok, message) => {
  if (!ok) {
    throw misuse(message);
  }
};
const callsOf = (mock) => {
  need(mock?._isMockFunction, 'This needs a mock function');
  return mock.mock.calls;
};
const ordered = (check) => (value, limit) => {
  for (const side of [value, limit]) {
    need(['number', 'bigint'].includes(typeof side), 'This needs a number');
  }
  return check(value, limit);
};

function throws(value, wanted, viaPromise) {
  let caught = viaPromise ? { value } : undefined;
  if (!viaPromise) {
    need(typeof value === 'function', 'This needs a function');
    try {
      value();
    } catch (error) {
      caught = { value: error };
    }
  }
  if (wanted === undefined || !caught) {
    return Boolean(caught);
  }
  const message = caught.value?.message ?? String(caught.value);
  if (typeof wanted === 'function') {
    return caught.value instanceof wanted;
  }
  if (typeof wanted === 'string') {
    return message.includes(wanted);
  }
  if (wanted instanceof RegExp) {
    return wanted.test(message);
  }
  return isLoose(wanted)
    ? wanted.asymmetricMatch(caught.value)
    : message === wanted.message;
}

function property(value, path, wanted) {
  need(value !== null && value !== undefined, 'This needs an object');
  const keys = Array.isArray(path)
    ? path
    : path.split(/[.[\]]+/).filter(Boolean);
  let holder = value;
  for (const key of keys.slice(0, -1)) {
    holder = holder?.[key];
  }
  const last = keys.at(-1);
  const found =
    holder !== null &&
    holder !== undefined &&
    (holder[last] !== undefined || inherits(Object(holder), last));
  return found && (!wanted.length || same(holder[last], wanted[0]));
}

const returnsOf = (mock) => {
  callsOf(mock);
  return mock.mock.results
    .filter(({ type }) => type === 'return')
    .map(({ value }) => value);
};

const matchers = {
  toBe: (a, b) => Object.is(a, b),
  toEqual: (a, b) => same(a, b),
  toStrictEqual: (a, b) => same(a, b, [items, types, holes], [], true),
  toMatchObject: (a, b) => {
    need(isObject(a) && isObject(b), 'toMatchObject needs two objects');
    return same(a, b, [items, subset]);
  },
  toBeNull: (a) => a === null,
  toBeUndefined: (a) => a === undefined,
  toBeDefined: (a) => a !== undefined,
  toBeTruthy: (a) => Boolean(a),
  toBeFalsy: (a) => !a,
  toBeNaN: (a) => Number.isNaN(a),
  toBeInstanceOf: (a, type) => {
    need(typeof type === 'function', 'toBeInstanceOf needs a class');
    return a instanceof type;
  },
  toBeGreaterThan: ordered((a, b) => a > b),
  toBeGreaterThanOrEqual: ordered((a, b) => a >= b),
  toBeLessThan: ordered((a, b) => a < b),
  toBeLessThanOrEqual: ordered((a, b) => a <= b),
  toBeCloseTo: (a, b, digits) => {
    need(
      typeof a === 'number' && typeof b === 'number',
      'This needs a number'
    );
    return near(a, b, digits);
  },
  toContain: (a, b) => {
    need(a !== null && a !== undefined, 'toContain needs a list');
    if (typeof a === 'string') {
      need(typeof b === 'string', 'toContain needs text to look for');
      return a.includes(b);
    }
    return Array.from(a).indexOf(b) !== -1;
  },
  toContainEqual: (a, b) => {
    need(a !== null && a !== undefined, 'toContainEqual needs a list');
    return Array.from(a).some((item) => same(item, b));
  },
  toHaveLength: (a, length) => {
    need(typeof a?.length === 'number', 'toHaveLength needs a length');
    return a.length === length;
  },
  toHaveProperty: (a, path, ...wanted) => property(a, path, wanted),
  toMatch: (a, b) => {
    need(typeof a === 'string', 'toMatch needs text');
    return typeof b === 'string' ? a.includes(b) : new RegExp(b).test(a);
  },
  toHaveBeenCalled: (a) => callsOf(a).length > 0,
  toHaveBeenCalledTimes: (a, times) => callsOf(a).length === times,
  toHaveBeenCalledWith: (a, ...args) =>
    callsOf(a).some((call) => same(args, call)),
  toHaveBeenLastCalledWith: (a, ...args) =>
    callsOf(a).length > 0 && same(args, callsOf(a).at(-1)),
  toHaveBeenNthCalledWith: (a, nth, ...args) =>
    callsOf(a).length >= nth && same(args, callsOf(a)[nth - 1]),
  toHaveReturned: (a) => returnsOf(a).length > 0,
  toHaveReturnedTimes: (a, times) => returnsOf(a).length === times,
  toHaveReturnedWith: (a, wanted) =>
    returnsOf(a).some((value) => same(value, wanted)),
  toHaveLastReturnedWith: (a, wanted) => {
    callsOf(a);
    const last = a.mock.results.at(-1);
    return last?.type === 'return' && same(last.value, wanted);
  },
  toHaveNthReturnedWith: (a, nth, wanted) => {
    callsOf(a);
    const result = a.mock.results[nth - 1];
    return result?.type === 'return' && same(result.value, wanted);
  }
};
Object.assign(matchers, {
  toBeCalled: matchers.toHaveBeenCalled,
  toBeCalledTimes: matchers.toHaveBeenCalledTimes,
  toBeCalledWith: matchers.toHaveBeenCalledWith,
  lastCalledWith: matchers.toHaveBeenLastCalledWith,
  nthCalledWith: matchers.toHaveBeenNthCalledWith,
  toReturn: matchers.toHaveReturned,
  toReturnTimes: matchers.toHaveReturnedTimes,
  toReturnWith: matchers.toHaveReturnedWith,
  lastReturnedWith: matchers.toHaveLastReturnedWith,
  nthReturnedWith: matchers.toHaveNthReturnedWith
});

const show = (value) =>
  inspect(value?._isMockFunction ? value.mock.calls : value, { depth: 4 });

function report(name, not, value, args) {
  const error = new Error(
    `expected ${not ? 'not ' : ''}${name}(${args
      .map(show)
      .join(', ')})\nreceived ${show(value)}`
  );
  error.matcherResult = { pass: not };
  return error;
}

/** How many checks ran in this test, for `expect.assertions`. */
const tally = { count: 0, wanted: undefined };

function check(name, not, value, args, viaPromise) {
  tally.count += 1;
  const pass =
    name === 'toThrow' || name === 'toThrowError'
      ? throws(value, args[0], viaPromise)
      : matchers[name](value, ...args);
  if (pass === not) {
    throw report(name, not, value, args);
  }
}

const NAMES = [...Object.keys(matchers), 'toThrow', 'toThrowError'];
const unknown = strict('expect().');

/** Matchers a project adds with `expect.extend`. */
const added = {};
function addedCheck(name, not, value, args, promise) {
  tally.count += 1;
  const self = {
    isNot: not,
    promise,
    equals: (a, b) => same(a, b),
    utils: { printExpected: show, printReceived: show, stringify: show }
  };
  const judge = ({ pass, message }) => {
    if (Boolean(pass) === not) {
      throw new Error(message?.() ?? `${name} failed`);
    }
  };
  const result = added[name].call(self, value, ...args);
  return typeof result?.then === 'function' ? result.then(judge) : judge(result);
}
function extend(more) {
  Object.assign(added, more);
  for (const name of Object.keys(more)) {
    expect[name] = (...args) =>
      loose(name, (value) => {
        const self = { isNot: false, equals: (a, b) => same(a, b) };
        return Boolean(added[name].call(self, value, ...args).pass);
      })(args[0]);
  }
}

function finishTally() {
  const { count, wanted } = tally;
  Object.assign(tally, { count: 0, wanted: undefined });
  const right =
    wanted === undefined || (wanted === 'some' ? count > 0 : count === wanted);
  if (!right) {
    throw new Error(`Expected ${wanted} checks, but ${count} ran`);
  }
}

function assertions(value, not) {
  const all = Object.create(unknown);
  for (const name of Object.keys(added)) {
    all[name] = (...args) => addedCheck(name, not, value, args, '');
  }
  for (const name of NAMES) {
    all[name] = (...args) => check(name, not, value, args, false);
  }
  return all;
}

function promised(value, not, settle) {
  const all = Object.create(unknown);
  for (const name of Object.keys(added)) {
    all[name] = async (...args) =>
      addedCheck(name, not, await settle(value), args, settle.name);
  }
  for (const name of NAMES) {
    all[name] = async (...args) =>
      check(name, not, await settle(value), args, true);
  }
  return all;
}

const resolved = (value) => {
  need(typeof value?.then === 'function', 'resolves needs a promise');
  return value;
};
const rejected = (value) => {
  const promise = typeof value === 'function' ? value() : value;
  need(typeof promise?.then === 'function', 'rejects needs a promise');
  return promise.then(
    (result) => {
      throw new Error(`Promise resolved to ${show(result)} and did not reject`);
    },
    (reason) => reason
  );
};

function expect(value) {
  const all = assertions(value, false);
  const lazy = (name, make) =>
    Object.defineProperty(all, name, { configurable: true, get: make });
  lazy('not', () => assertions(value, true));
  for (const [name, settle] of [
    ['resolves', resolved],
    ['rejects', rejected]
  ]) {
    lazy(name, () =>
      Object.assign(promised(value, false, settle), {
        not: promised(value, true, settle)
      })
    );
  }
  return all;
}

module.exports = {
  expect: Object.assign(
    Object.setPrototypeOf(expect, strict('expect.')),
    matching,
    {
      anything: () => matching.anything(),
      not: inverted,
      extend,
      assertions: (count) => {
        tally.wanted = count;
      },
      hasAssertions: () => {
        tally.wanted = 'some';
      }
    }
  ),
  added,
  finishTally,
  same,
  parts: {
    has,
    holes,
    isLoose,
    isObject,
    items,
    keysOf,
    loose,
    matching,
    misuse,
    near,
    need,
    ordered,
    show,
    types
  }
};
