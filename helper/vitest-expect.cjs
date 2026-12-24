const { parts, same } = require('./expect.cjs');
const createSnapshots = require('./snapshots.cjs');
const strict = require('./strict.cjs');

const { has, holes, isLoose, isObject, items, keysOf, loose, matching } = parts;
const { near, need, ordered, show, types } = parts;
const realSetTimeout = setTimeout;
const missing = (value) => value === null || value === undefined;
const pause = (ms) => new Promise((done) => realSetTimeout(done, ms));
const tag = (value) => Object.prototype.toString.call(value).slice(8, -1);

/** What Vitest is stricter about than Jest, and invalid dates, which only Vitest finds equal. */
function vitestParts(a, b, rules, seen, strictly) {
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
    return false;
  }
  if (a instanceof Date && b instanceof Date) {
    return Object.is(Number(a), Number(b));
  }
  const lonely = (x, y) =>
    keysOf(x).some((key) => isLoose(x[key]) && !has(y, key));
  if (isObject(a) && isObject(b) && (lonely(a, b) || lonely(b, a))) {
    return false;
  }
  if (a instanceof URL && b instanceof URL) {
    return a.href === b.href;
  }
  if (tag(a).startsWith('Temporal.') && tag(a) === tag(b)) {
    return String(a) === String(b);
  }
  if (!(a instanceof Error && b instanceof Error) || a === b) {
    return undefined;
  }
  if (seen.some(([left, right]) => left === a && right === b)) {
    return true;
  }
  const inner = [...seen, [a, b]];
  const equal = (x, y) => same(x, y, rules, inner, strictly);
  return (
    tag(a) === tag(b) &&
    a.name === b.name &&
    a.message === b.message &&
    (b.cause === undefined || equal(a.cause, b.cause)) &&
    (!(a instanceof AggregateError && b instanceof AggregateError) ||
      equal(a.errors, b.errors)) &&
    equal({ ...a }, { ...b })
  );
}

const inherits = (object, key) =>
  isObject(object) &&
  object !== Object.prototype &&
  (has(object, key) || inherits(Object.getPrototypeOf(object), key));
const WHOLE = [Error, Array, Date, Set, Map];
function subset(object, wanted, rules, seen) {
  if (!isObject(wanted) || WHOLE.some((kind) => wanted instanceof kind)) {
    return undefined;
  }
  if (seen.some(([, right]) => right === wanted)) {
    return same(object, wanted, withoutSubset(rules), seen);
  }
  const inner = [...seen, [object, wanted]];
  return Object.keys(wanted).every(
    (key) =>
      inherits(object, key) && same(object[key], wanted[key], rules, inner)
  );
}
const withoutSubset = (rules = []) => rules.filter((rule) => rule !== subset);

function buffers(a, b) {
  const isBytes = (value) =>
    value instanceof ArrayBuffer || value instanceof DataView;
  if (!isBytes(a) || !isBytes(b)) {
    return undefined;
  }
  const bytes = (value) => Buffer.from(value.buffer ?? value);
  return bytes(a).equals(bytes(b));
}

const samples = {
  objectContaining: (value, sample, rules) => {
    need(isObject(sample), 'objectContaining needs an object');
    return keysOf(sample).every(
      (key) =>
        key in Object(value ?? {}) &&
        same(sample[key], value[key], withoutSubset(rules))
    );
  },
  arrayContaining: (value, sample, rules) => {
    need(Array.isArray(sample), 'arrayContaining needs a list');
    return (
      !sample.length ||
      (Array.isArray(value) &&
        sample.every((item) =>
          value.some((other) => same(item, other, withoutSubset(rules)))
        ))
    );
  },
  schemaMatching: (value, sample) => {
    const result = sample['~standard'].validate(value);
    need(!(result instanceof Promise), 'schemaMatching needs a sync schema');
    return !result.issues?.length;
  }
};

/** `a.b[0].c`, where a backslash keeps a dot or a bracket. */
function stepsOf(path) {
  return (
    path
      .replace(/([^\\])\[/g, '$1.[')
      .match(/(\\\.|[^.]+?)+/g)
      ?.map((step) => {
        const [, index] = /^\[(\d+)\]$/.exec(step) ?? [];
        return index ?? step.replace(/\\([.[\]])/g, '$1');
      }) ?? []
  );
}
function readPath(value, path) {
  if (has(value, path)) {
    return { exists: true, value: value[path] };
  }
  const steps = stepsOf(path);
  let holder = value;
  for (const step of steps.slice(0, -1)) {
    holder = holder?.[step];
  }
  const last = steps.at(-1);
  return {
    exists: !missing(holder) && last in Object(holder),
    value: holder?.[last]
  };
}

module.exports = function createExpect({ root, runningTest }) {
  const custom = [];
  const basic = () => [...custom, items, vitestParts];
  const equal = (a, b, rules = basic()) => same(a, b, rules);
  const strictly = (a, b, rules = [types, holes, buffers]) =>
    same(a, b, [...basic(), ...rules], [], true);
  const partly = (a, b) => same(a, b, [...custom, items, subset, vitestParts]);
  const snapshots = createSnapshots({ root, runningTest, partly });
  let state;
  const reset = () => {
    state = { calls: 0, wanted: undefined, soft: [], waiting: [], polls: [] };
  };
  reset();

  const callsOf = (value) => {
    need(value?._isMockFunction === true, `${show(value)} is not a spy`);
    return value.mock.calls;
  };
  const resultsOf = (value, list) => {
    callsOf(value);
    need(value.mock[list], 'This needs a mock made with vi.fn()');
    return value.mock[list];
  };
  const sameCall = (call, args) =>
    Boolean(call) &&
    call.length === args.length &&
    call.every((arg, i) => equal(arg, args[i]));
  const earlier = (first, second, strictlyCalled) => {
    const [a, b] = [first, second].map((mock) => {
      callsOf(mock);
      return mock.mock.invocationCallOrder[0];
    });
    return a === undefined ? !strictlyCalled : b !== undefined && a < b;
  };

  function thrown(value, promise) {
    if (promise === 'rejects') {
      return { value };
    }
    if (promise === 'resolves' && typeof value !== 'function') {
      return undefined;
    }
    need(typeof value === 'function', 'This needs a function');
    try {
      value();
      return undefined;
    } catch (error) {
      return { value: error };
    }
  }
  function throws(value, wanted, promise) {
    const caught = thrown(value, promise);
    if (!caught || wanted === undefined) {
      return Boolean(caught);
    }
    const error = caught.value;
    if (typeof wanted === 'string' || wanted instanceof RegExp) {
      const message = typeof error === 'string' ? error : error?.message ?? '';
      return typeof wanted === 'string'
        ? message.includes(wanted)
        : wanted.test(message);
    }
    if (typeof wanted === 'function') {
      return Boolean(error) && error instanceof wanted;
    }
    return equal(error, wanted);
  }

  const contains = (value, item) => {
    need(!missing(value), 'toContain needs a list');
    return typeof value === 'string'
      ? value.includes(String(item))
      : Array.from(value).indexOf(item) !== -1;
  };
  const returned = ({ type }) => type !== 'throw';
  const fulfilled = ({ type }) => type === 'fulfilled';
  const gave = (type, wanted) => (result) =>
    result?.type === type && equal(result.value, wanted);

  /** Each check gets the value, then what the test passed. */
  const checks = {
    toBe: Object.is,
    toEqual: (a, b) => equal(a, b),
    toStrictEqual: (a, b) => strictly(a, b),
    toMatchObject: partly,
    toBeNull: (a) => a === null,
    toBeUndefined: (a) => a === undefined,
    toBeDefined: (a) => a !== undefined,
    toBeNullable: missing,
    toBeTruthy: Boolean,
    toBeFalsy: (a) => !a,
    toBeNaN: Number.isNaN,
    toBeTypeOf: (a, name) => typeof a === name,
    toBeInstanceOf: (a, type) => {
      need(typeof type === 'function', 'toBeInstanceOf needs a class');
      return a instanceof type;
    },
    toBeGreaterThan: ordered((a, b) => a > b),
    toBeGreaterThanOrEqual: ordered((a, b) => a >= b),
    toBeLessThan: ordered((a, b) => a < b),
    toBeLessThanOrEqual: ordered((a, b) => a <= b),
    toBeCloseTo: near,
    toSatisfy: (a, test) => Boolean(test(a)),
    toBeOneOf: (a, options) => {
      need(
        Array.isArray(options) || options instanceof Set,
        'toBeOneOf needs a list or a set'
      );
      const list = [...options];
      return !list.length || list.some((option) => equal(option, a));
    },
    toMatch: (a, b) => {
      need(typeof a === 'string', 'toMatch needs text');
      return typeof b === 'string' ? a.includes(b) : Boolean(a.match(b));
    },
    toContain: contains,
    toContainEqual: (a, b) => Array.from(a).some((item) => equal(item, b)),
    toHaveLength: (a, length) => {
      const size = a instanceof Set || a instanceof Map ? a.size : a?.length;
      need(!missing(size), 'toHaveLength needs a length');
      return size === length;
    },
    toHaveProperty: (a, path, ...wanted) => {
      need(!missing(a), 'toHaveProperty needs an object');
      const text = Array.isArray(path)
        ? path.map((key) => String(key).replace(/([.[\]])/g, '\\$1')).join('.')
        : path;
      const found =
        Array.isArray(path) && path.length === 1 && has(a, path[0])
          ? { exists: true, value: a[path[0]] }
          : readPath(a, text);
      return found.exists && (!wanted.length || equal(wanted[0], found.value));
    },
    toHaveBeenCalled: (a) => callsOf(a).length > 0,
    toHaveBeenCalledOnce: (a) => callsOf(a).length === 1,
    toHaveBeenCalledTimes: (a, times) => callsOf(a).length === times,
    toHaveBeenCalledWith: (a, ...args) =>
      callsOf(a).some((call) => sameCall(call, args)),
    toHaveBeenCalledExactlyOnceWith: (a, ...args) =>
      callsOf(a).length === 1 && sameCall(callsOf(a)[0], args),
    toHaveBeenLastCalledWith: (a, ...args) => sameCall(callsOf(a).at(-1), args),
    toHaveBeenNthCalledWith: (a, nth, ...args) =>
      sameCall(callsOf(a)[nth - 1], args),
    toHaveBeenCalledBefore: (a, b, needed = true) => earlier(a, b, needed),
    toHaveBeenCalledAfter: (a, b, needed = true) => earlier(b, a, needed),
    toHaveReturned: (a) => resultsOf(a, 'results').some(returned),
    toHaveReturnedTimes: (a, times) =>
      resultsOf(a, 'results').filter(returned).length === times,
    toHaveReturnedWith: (a, wanted) =>
      resultsOf(a, 'results').some(gave('return', wanted)),
    toHaveLastReturnedWith: (a, wanted) =>
      gave('return', wanted)(resultsOf(a, 'results').at(-1)),
    toHaveNthReturnedWith: (a, nth, wanted) =>
      gave('return', wanted)(resultsOf(a, 'results')[nth - 1]),
    toHaveResolved: (a) => resultsOf(a, 'settledResults').some(fulfilled),
    toHaveResolvedTimes: (a, times) =>
      resultsOf(a, 'settledResults').filter(fulfilled).length === times,
    toHaveResolvedWith: (a, wanted) =>
      resultsOf(a, 'settledResults').some(gave('fulfilled', wanted)),
    toHaveLastResolvedWith: (a, wanted) =>
      gave('fulfilled', wanted)(resultsOf(a, 'settledResults').at(-1)),
    toHaveNthResolvedWith: (a, nth, wanted) =>
      gave('fulfilled', wanted)(resultsOf(a, 'settledResults')[nth - 1])
  };
  Object.assign(checks, {
    toBeCalled: checks.toHaveBeenCalled,
    toBeCalledTimes: checks.toHaveBeenCalledTimes,
    toBeCalledWith: checks.toHaveBeenCalledWith,
    toReturn: checks.toHaveReturned,
    toReturnTimes: checks.toHaveReturnedTimes,
    toReturnWith: checks.toHaveReturnedWith
  });

  /** One `expect(value)`. Words such as `not` and `deep` change how the next check reads the value. */
  function Assertion(value, flags) {
    this._obj = value;
    Object.defineProperty(this, 'flags', { value: flags });
  }
  const base = Object.setPrototypeOf(Assertion.prototype, strict('expect().'));
  const fail = (self, name, args) => {
    const { message, not } = self.flags;
    const text = args.map(show).join(', ');
    const error = new Error(
      `${message ? `${message}: ` : ''}expected ${not ? 'not ' : ''}${name}(${text})\nreceived ${show(self._obj)}`
    );
    error.name = 'AssertionError';
    return error;
  };
  const judge = (self, name, pass, args) => {
    if (Boolean(pass) === Boolean(self.flags.not)) {
      throw fail(self, name, args);
    }
  };

  /** Runs a check now, or when the promise settles, or again and again. */
  function perform(self, name, work) {
    const { settle, soft, poll } = self.flags;
    if (poll) {
      return polled(self, name, work);
    }
    const softly = (error) => {
      if (!soft) {
        throw error;
      }
      state.soft.push(error);
    };
    if (settle) {
      const note = { name, awaited: false };
      const promise = settle()
        .then((value) => {
          self._obj = value;
          return work();
        })
        .catch(softly);
      note.end = promise.then(
        () => undefined,
        (error) => ({ error })
      );
      state.waiting.push(note);
      return watched(note, () => promise);
    }
    try {
      const result = work();
      return typeof result?.then === 'function' ? result.catch(softly) : result;
    } catch (error) {
      return softly(error);
    }
  }
  /** A promise that knows whether the test waits for it. */
  function watched(note, start) {
    const listen = (method) => (...args) => {
      note.awaited = true;
      note.running ??= start();
      return note.running[method](...args);
    };
    return {
      then: listen('then'),
      catch: listen('catch'),
      finally: listen('finally'),
      [Symbol.toStringTag]: 'Promise'
    };
  }
  const ONCE = /snapshot|throw/i;
  function polled(self, name, work) {
    if (ONCE.test(name)) {
      throw new SyntaxError(`expect.poll() cannot be used with .${name}()`);
    }
    const { read, interval, timeout } = self.flags.poll;
    const note = { name, awaited: false };
    state.polls.push(note);
    const start = async () => {
      let expired = false;
      const end = pause(timeout).then(() => {
        expired = true;
      });
      let last = new Error('expect.poll() did not get a value in time');
      while (!expired) {
        try {
          const step = (async () => {
            self._obj = await read();
            await work();
            return true;
          })();
          if (await Promise.race([step, end])) {
            return;
          }
        } catch (error) {
          last = error;
          await Promise.race([pause(interval), end]);
        }
      }
      throw last;
    };
    return watched(note, start);
  }
  const method = (name, work) =>
    Object.defineProperty(base, name, {
      configurable: true,
      writable: true,
      value(...args) {
        return perform(this, name, () => work(this, args));
      }
    });
  const getter = (name, get) =>
    Object.defineProperty(base, name, { configurable: true, get });

  for (const [name, check] of Object.entries(checks)) {
    method(name, (self, args) =>
      judge(self, name, check(self._obj, ...args), args)
    );
  }
  for (const name of ['toThrow', 'toThrowError', 'throw', 'throws', 'Throw']) {
    method(name, (self, args) => {
      const { promise } = self.flags;
      const [wanted, message] = args;
      const pass =
        throws(self._obj, wanted, promise) &&
        (message === undefined || throws(self._obj, message, promise));
      judge(self, name, pass, args);
    });
  }
  for (const [name, check] of Object.entries(snapshots.checks)) {
    method(name, (self, args) => {
      need(!self.flags.not, `${name} cannot be used with "not"`);
      const value = /^toThrow/.test(name)
        ? thrown(self._obj, self.flags.promise)?.value
        : self._obj;
      check(value, args, self.flags.message);
    });
  }

  getter('not', function not() {
    this.flags.not = true;
    return this;
  });
  getter('resolves', function resolves() {
    const promise = this._obj;
    need(typeof promise?.then === 'function', 'resolves needs a promise');
    return new Assertion(promise, {
      ...this.flags,
      promise: 'resolves',
      settle: async () => {
        try {
          return await promise;
        } catch (cause) {
          throw new Error(`promise rejected ${show(cause)} instead of resolving`, { cause });
        }
      }
    });
  });
  getter('rejects', function rejects() {
    const given = this._obj;
    const promise = typeof given === 'function' ? given() : given;
    need(typeof promise?.then === 'function', 'rejects needs a promise');
    return new Assertion(promise, {
      ...this.flags,
      promise: 'rejects',
      settle: () =>
        Promise.resolve(promise).then(
          (value) => {
            throw new Error(`promise resolved ${show(value)} instead of rejecting`);
          },
          (error) => error
        )
    });
  });

  require('./chai.cjs')({ base, getter, method, judge, strictly, throws, Assertion, readPath, has, need });
  for (const [name, check, ...args] of [
    ['called', 'toHaveBeenCalled'],
    ['calledOnce', 'toHaveBeenCalledOnce'],
    ['calledTwice', 'toHaveBeenCalledTimes', 2],
    ['calledThrice', 'toHaveBeenCalledTimes', 3]
  ]) {
    getter(name, function word() {
      return this[check](...args);
    });
  }
  for (const [name, check] of [
    ['callCount', 'toHaveBeenCalledTimes'],
    ['calledWith', 'toHaveBeenCalledWith'],
    ['calledOnceWith', 'toHaveBeenCalledExactlyOnceWith'],
    ['lastCalledWith', 'toHaveBeenLastCalledWith'],
    ['nthCalledWith', 'toHaveBeenNthCalledWith'],
    ['returned', 'toHaveReturnedWith'],
    ['returnedWith', 'toHaveReturnedWith'],
    ['returnedTimes', 'toHaveReturnedTimes'],
    ['lastReturnedWith', 'toHaveLastReturnedWith'],
    ['nthReturnedWith', 'toHaveNthReturnedWith'],
    ['calledBefore', 'toHaveBeenCalledBefore'],
    ['calledAfter', 'toHaveBeenCalledAfter']
  ]) {
    base[name] = base[check];
  }

  const expect = (value, message) => {
    state.calls += 1;
    return new Assertion(value, { message });
  };
  const utils = {
    printExpected: show,
    printReceived: show,
    stringify: show,
    diff: (a, b) => `expected ${show(a)}\nreceived ${show(b)}`,
    matcherHint: (name, received = 'received', expected = 'expected') =>
      `expect(${received}).${name.replace(/^\./, '')}(${expected})`,
    iterableEquality: (a, b) => items(a, b, basic(), []),
    subsetEquality: (a, b) => subset(a, b, [items, subset, vitestParts], [])
  };
  const contextOf = (flags) => ({
    ...expect.getState(),
    isNot: Boolean(flags.not),
    promise: flags.promise ?? '',
    equals: (a, b, testers = [], exact = false) =>
      same(a, b, [...testers, vitestParts], [], exact),
    customTesters: [],
    task: runningTest()?.task,
    utils
  });
  const pickLoose = (name, not) => (...args) =>
    loose(not ? `not.${name}` : name, (value, _sample, rules) => {
      const pass = not
        ? !matching[name](...args).asymmetricMatch(value, rules)
        : matching[name](...args).asymmetricMatch(value, rules);
      return pass;
    })(args[0]);
  const looseBy = (check, name) => (...args) =>
    loose(name, (value) =>
      Boolean(check.call(contextOf({}), value, ...args).pass)
    )(args[0]);
  const containing = (name, not) =>
    loose(not ? `not.${name}` : name, (value, sample, rules) =>
      samples[name](value, sample, rules) !== not
    );
  const TEXT = ['stringContaining', 'stringMatching', 'closeTo'];

  Object.assign(Object.setPrototypeOf(expect, strict('expect.')), {
    any: matching.any,
    anything: () => matching.anything(),
    not: Object.setPrototypeOf({}, strict('expect.not.')),
    extend(more) {
      for (const [name, check] of Object.entries(more)) {
        method(name, (self, args) => {
          const decide = ({ pass, message }) => {
            if (Boolean(pass) === Boolean(self.flags.not)) {
              const { message: own } = self.flags;
              throw new Error(`${own ? `${own}: ` : ''}${message()}`);
            }
          };
          const result = check.call(contextOf(self.flags), self._obj, ...args);
          return typeof result?.then === 'function'
            ? result.then(decide)
            : decide(result);
        });
        expect[name] = looseBy(check, name);
        expect.not[name] = looseBy(function flipped(...args) {
          return { pass: !check.apply(this, args).pass };
        }, `not.${name}`);
      }
    },
    addEqualityTesters: (testers) =>
      custom.push(
        ...testers.map((tester) => (a, b, rules) =>
          tester.call({ equals: (x, y) => equal(x, y) }, a, b, rules)
        )
      ),
    addSnapshotSerializer: snapshots.addSerializer,
    assertions(count) {
      state.wanted = count;
    },
    hasAssertions() {
      state.wanted = 'some';
    },
    getState: () => ({
      assertionCalls: state.calls,
      currentTestName: runningTest()?.fullName ?? '',
      testPath: runningTest()?.path
    }),
    setState: () => undefined,
    soft: (value, message) => {
      state.calls += 1;
      return new Assertion(value, { message, soft: true });
    },
    poll: (read, { interval = 50, timeout = 1000, message } = {}) => {
      state.calls += 1;
      return new Assertion(undefined, {
        message,
        poll: { read, interval, timeout }
      });
    },
    unreachable(message) {
      throw new Error(`expected ${message ? `"${message}" ` : ''}not to be reached`);
    }
  });
  for (const name of Object.keys(samples)) {
    expect[name] = containing(name, false);
    expect.not[name] = containing(name, true);
  }
  for (const name of TEXT) {
    expect[name] = pickLoose(name, false);
    expect.not[name] = pickLoose(name, true);
  }
  for (const name of ['toSatisfy', 'toBeOneOf']) {
    const check = (value, ...args) => ({ pass: checks[name](value, ...args) });
    expect[name] = looseBy(check, name);
    expect.not[name] = looseBy(
      (...args) => ({ pass: !check(...args).pass }),
      `not.${name}`
    );
  }

  return {
    expect,
    reset,
    /** What is still wrong after the test ran: promises nobody awaited, soft checks, a wrong count. */
    async settle() {
      const { waiting, polls, soft, calls, wanted } = state;
      for (const note of waiting) {
        const late = await note.end;
        if (late && !note.awaited) {
          throw late.error;
        }
      }
      if (soft.length) {
        throw soft[0];
      }
      const forgotten = polls.find(({ awaited }) => !awaited);
      if (forgotten) {
        throw new Error(`expect.poll().${forgotten.name}() was not awaited`);
      }
      const right =
        wanted === undefined || (wanted === 'some' ? calls > 0 : calls === wanted);
      if (!right) {
        throw new Error(`Expected ${wanted} checks, but ${calls} ran`);
      }
    }
  };
};
