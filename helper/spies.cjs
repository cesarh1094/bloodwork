'use strict';

/** Mock functions as Vitest has them. `mocks.cjs` holds the ones Jest has. */
const isMockFunction = (value) =>
  typeof value === 'function' && value._isMockFunction === true;
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const isObject = (value) => value !== null && typeof value === 'object';
const nothing = function nothing() {};
const LISTS = [
  'calls',
  'contexts',
  'instances',
  'invocationCallOrder',
  'results',
  'settledResults'
];
const FIXED = ['length', 'name', 'prototype', 'arguments', 'caller'];

const lookUp = (object, key) => {
  for (let at = object; at; at = Object.getPrototypeOf(at)) {
    const found = Object.getOwnPropertyDescriptor(at, key);
    if (found) {
      return { holder: at, descriptor: found };
    }
  }
  return {};
};

module.exports = function createSpies() {
  const made = new Set();
  let restores = new Set();
  let order = 0;

  /** Runs once per call. `shared` is the mock on the prototype, for a method of an instance. */
  function record({ mock, config, original, shared, methods }, self, args, made) {
    const states = shared ? [mock.mock, shared.mock] : [mock.mock];
    const result = { type: 'incomplete', value: undefined };
    const settled = { type: 'incomplete', value: undefined };
    order += 1;
    const places = states.map((state) => {
      state.calls.push(args);
      state.invocationCallOrder.push(order);
      state.results.push(result);
      state.settledResults.push(settled);
      state.instances.push(self);
      return { state, at: state.contexts.push(self) - 1 };
    });
    const run =
      config.once.shift() ??
      config.run ??
      shared?.nextRun() ??
      original ??
      nothing;
    let value;
    try {
      if (made) {
        follow(mock, run === nothing ? undefined : run, methods);
        value = Reflect.construct(run, args, made);
        ownMethods(value, mock, methods);
      } else {
        value = Reflect.apply(run, self, args);
      }
    } catch (error) {
      Object.assign(result, { type: 'throw', value: error });
      Object.assign(settled, { type: 'rejected', value: error });
      throw error;
    }
    Object.assign(result, { type: 'return', value });
    if (made) {
      for (const { state, at } of places) {
        state.contexts[at] = value;
        state.instances[at] = value;
      }
    }
    const settle = (type) => (value) =>
      void Object.assign(settled, { type, value });
    if (value instanceof Promise) {
      value.then(settle('fulfilled'), settle('rejected'));
    } else {
      settle('fulfilled')(value);
    }
    return value;
  }

  /** Instances find the methods of the class that stands in. */
  function follow(mock, run, methods) {
    const parent = run?.prototype ?? Object.prototype;
    if (
      !methods.length &&
      mock.prototype !== parent &&
      Object.getPrototypeOf(mock.prototype) !== parent
    ) {
      Object.setPrototypeOf(mock.prototype, parent);
    }
  }

  /** Each instance of an automatic mock counts its own calls, and its class counts them all. */
  function ownMethods(value, mock, methods) {
    for (const key of methods) {
      const shared = mock.prototype[key];
      if (value[key] === shared && isMockFunction(shared)) {
        value[key] = create({ name: String(key), shared });
      }
    }
  }

  function create({
    name = 'Mock',
    original,
    first,
    label = 'vi.fn()',
    restore,
    shared,
    methods = []
  } = {}) {
    const config = { run: first, once: [], label };
    const mock = {
      [name]: function (...args) {
        return record(parts, new.target ? undefined : this, args, new.target);
      }
    }[name];
    const parts = { mock, config, original, shared, methods };
    const state = Object.defineProperty({}, 'lastCall', {
      enumerable: true,
      get: () => state.calls.at(-1)
    });
    const clear = () => {
      for (const list of LISTS) {
        state[list] = [];
      }
      return mock;
    };
    clear();
    const next = () => config.once[0] ?? config.run;
    const change = (work) => {
      work();
      follow(mock, next() ?? original, methods);
      return mock;
    };
    const always = (run) =>
      change(() => {
        config.run = run;
      });
    const once = (run) => change(() => config.once.push(run));
    const plain = (method, give) =>
      function answer() {
        if (new.target) {
          throw new TypeError(
            `Cannot use \`${method}\` when called with \`new\`. Use \`mockImplementation\` with a \`class\` keyword instead.`
          );
        }
        return give();
      };
    const answers = (method, give) => ({
      [method]: (value) => always(plain(method, () => give(value))),
      [`${method}Once`]: (value) =>
        once(plain(`${method}Once`, () => give(value)))
    });
    const throwing = (value) =>
      function thrower() {
        throw value;
      };
    const source = original ?? first;
    for (const key of source ? Reflect.ownKeys(source) : []) {
      if (!FIXED.includes(key) && !has(mock, key)) {
        Object.defineProperty(
          mock,
          key,
          Object.getOwnPropertyDescriptor(source, key)
        );
      }
    }
    Object.defineProperties(mock, {
      length: { configurable: true, writable: true, value: source?.length ?? 0 },
      mock: { enumerable: true, value: state }
    });
    Object.assign(mock, {
      _isMockFunction: true,
      getMockImplementation: next,
      mockImplementation: always,
      mockImplementationOnce: once,
      ...answers('mockReturnValue', (value) => value),
      ...answers('mockResolvedValue', (value) => Promise.resolve(value)),
      ...answers('mockRejectedValue', (value) => Promise.reject(value)),
      mockThrow: (value) => always(throwing(value)),
      mockThrowOnce: (value) => once(throwing(value)),
      mockReturnThis: () =>
        always(function self() {
          return this;
        }),
      withImplementation(run, work) {
        const before = { run: config.run, once: config.once };
        const back = () => change(() => Object.assign(config, before));
        change(() => Object.assign(config, { run, once: [] }));
        const result = work();
        return typeof result?.then === 'function' ? result.then(back) : back();
      },
      mockClear: clear,
      mockReset() {
        clear();
        config.label = label;
        return change(() => Object.assign(config, { run: first, once: [] }));
      },
      mockRestore() {
        mock.mockReset();
        restore?.();
      },
      mockName(given) {
        config.label = given;
        return mock;
      },
      getMockName: () => config.label || 'vi.fn()'
    });
    Object.defineProperty(mock, 'nextRun', {
      value: () => config.once.shift() ?? config.run
    });
    if (Symbol.dispose) {
      mock[Symbol.dispose] = () => mock.mockRestore();
    }
    if (restore) {
      restores.add(restore);
    }
    follow(mock, next() ?? original, methods);
    made.add(mock);
    return mock;
  }

  function spyOn(object, key, access) {
    if (!isObject(object) && typeof object !== 'function') {
      throw new Error(
        object === null || object === undefined
          ? 'The vi.spyOn() function could not find an object to spy upon. The first argument must be defined.'
          : 'Vitest cannot spy on a primitive value.'
      );
    }
    const { holder, descriptor } = lookUp(object, key);
    if (!descriptor && !(key in object)) {
      throw new Error(
        `The property "${String(key)}" is not defined on the ${typeof object}.`
      );
    }
    const isExport = !access && descriptor?.get;
    const slot = access ?? (isExport ? 'get' : 'value');
    const found = descriptor ? descriptor[slot] ?? undefined : object[key];
    const original = isExport ? found() : found ?? (access ? found : object[key]);
    if (typeof original !== 'function' && !(access && !original)) {
      throw new Error(
        `vi.spyOn() can only spy on a function. Received ${typeof original}.`
      );
    }
    if (isMockFunction(original)) {
      return original;
    }
    const label = original?.name || 'vi.fn()';
    const mock = create({
      name: original?.name || 'Mock',
      original,
      label,
      restore: () => {
        if (holder !== object) {
          delete object[key];
        } else {
          Object.defineProperty(object, key, descriptor);
        }
      }
    });
    const { value: _value, ...rest } = descriptor ?? {
      configurable: true,
      writable: true
    };
    if (slot !== 'value') {
      delete rest.writable;
    }
    Object.defineProperty(object, key, {
      ...rest,
      [slot]: isExport ? () => mock : mock
    });
    return mock;
  }

  const methodsOf = (prototype) =>
    Reflect.ownKeys(prototype ?? {}).filter((key) => {
      const { value } = Object.getOwnPropertyDescriptor(prototype, key);
      return typeof value === 'function';
    });

  /** A copy whose functions do nothing. With `keep` they still work, and only record. */
  function copy(source, keep) {
    const seen = new Map();
    const callable = (value) =>
      create({
        name: value.name,
        original: keep ? value : undefined,
        methods: methodsOf(value.prototype)
      });
    const convert = (value) => {
      if (seen.has(value)) {
        return seen.get(value);
      }
      if (Array.isArray(value)) {
        return keep ? value.map(convert) : [];
      }
      const plain =
        Object.prototype.toString.call(value) === '[object Object]' ||
        value?.__esModule;
      if (isMockFunction(value) || (typeof value !== 'function' && !plain)) {
        return value;
      }
      const target = plain ? {} : callable(value);
      seen.set(value, target);
      fill(value, target);
      if (!plain && value.prototype && (!keep || methodsOf(value.prototype).length)) {
        fill(value.prototype, target.prototype);
      }
      return target;
    };
    const fill = (from, to) => {
      const done = new Set();
      for (
        let at = from;
        at && at !== Object.prototype && at !== Function.prototype;
        at = Object.getPrototypeOf(at)
      ) {
        for (const key of Reflect.ownKeys(at)) {
          const skip =
            done.has(key) ||
            (typeof at === 'function' && FIXED.includes(key)) ||
            key === '__esModule';
          done.add(key);
          if (!skip) {
            fillOne(at, key, from, to);
          }
        }
      }
    };
    const fillOne = (at, key, from, to) => {
      const descriptor = Object.getOwnPropertyDescriptor(at, key);
      if (descriptor.get && !from.__esModule) {
        const quiet = {
          configurable: true,
          enumerable: descriptor.enumerable,
          get: () => undefined,
          set: descriptor.set && nothing
        };
        Object.defineProperty(to, key, keep ? descriptor : quiet);
      } else {
        Object.defineProperty(to, key, {
          configurable: true,
          enumerable: descriptor.enumerable,
          writable: true,
          value: convert(from[key])
        });
      }
    };
    return convert(source);
  }

  return {
    copy,
    fn: (run) =>
      isMockFunction(run) ? run : create({ first: run, name: run?.name || 'Mock' }),
    spyOn,
    isMockFunction,
    clearAll: () => made.forEach((mock) => mock.mockClear()),
    resetAll: () => made.forEach((mock) => mock.mockReset()),
    restoreAll: () => {
      const all = restores;
      restores = new Set();
      all.forEach((restore) => restore());
    }
  };
};
