'use strict';

let restores = new Set();
let configs = new WeakMap();
let states = new WeakMap();
let order = 0;

const freshState = () => ({
  calls: [],
  contexts: [],
  instances: [],
  invocationCallOrder: [],
  results: []
});
const from = (map, mock, make) => {
  if (!map.has(mock)) {
    map.set(mock, make());
  }
  return map.get(mock);
};
const configOf = (mock) => from(configs, mock, () => ({ once: [] }));
const stateOf = (mock) => {
  const state = from(states, mock, freshState);
  state.lastCall = state.calls.at(-1);
  return state;
};
const isMockFunction = (value) => value?._isMockFunction === true;

function record(mock, self, args) {
  const state = stateOf(mock);
  const config = configOf(mock);
  const result = { type: 'incomplete', value: undefined };
  state.instances.push(self);
  state.contexts.push(self);
  state.calls.push(args);
  state.results.push(result);
  state.invocationCallOrder.push((order += 1));
  try {
    const run = config.once.length ? config.once.shift() : config.run;
    const value = run?.apply(self, args);
    Object.assign(result, { type: 'return', value });
    return value;
  } catch (error) {
    Object.assign(result, { type: 'throw', value: error });
    throw error;
  }
}

function create({ length = 0, name: given, restore } = {}) {
  let name = given ?? 'jest.fn()';
  function mock(...args) {
    return record(mock, this, args);
  }
  const always = (run) => {
    configOf(mock).run = run;
    return mock;
  };
  const once = (run) => {
    configOf(mock).once.push(run);
    return mock;
  };
  Object.defineProperties(mock, {
    length: { configurable: true, value: length },
    name: { configurable: true, value: given ?? 'mockConstructor' },
    mock: {
      enumerable: true,
      get: () => stateOf(mock),
      set: (state) => states.set(mock, state)
    }
  });
  if (restore) {
    restores.add(restore);
  }
  return Object.assign(mock, {
    _isMockFunction: true,
    getMockImplementation: () => configOf(mock).run,
    mockClear() {
      states.delete(mock);
      return mock;
    },
    mockReset() {
      states.delete(mock);
      configs.delete(mock);
      return mock;
    },
    mockRestore() {
      mock.mockReset();
      restore?.();
    },
    mockImplementation: always,
    mockImplementationOnce: once,
    mockReturnValue: (value) => always(() => value),
    mockReturnValueOnce: (value) => once(() => value),
    mockResolvedValue: (value) => always(() => Promise.resolve(value)),
    mockResolvedValueOnce: (value) => once(() => Promise.resolve(value)),
    mockRejectedValue: (value) => always(() => Promise.reject(value)),
    mockRejectedValueOnce: (value) => once(() => Promise.reject(value)),
    mockReturnThis: () =>
      always(function self() {
        return this;
      }),
    withImplementation(run, work) {
      const config = configOf(mock);
      const before = config.run;
      config.run = run;
      const restoreRun = () => {
        config.run = before;
      };
      let result;
      try {
        result = work();
      } catch (error) {
        restoreRun();
        throw error;
      }
      if (typeof result?.then === 'function') {
        return Promise.resolve(result).finally(restoreRun);
      }
      restoreRun();
      return undefined;
    },
    mockName(next) {
      name = next;
      return mock;
    },
    getMockName: () => name
  });
}

function fn(run) {
  const mock = create({ length: run?.length });
  return run ? mock.mockImplementation(run) : mock;
}

function descriptorOf(object, key) {
  for (let at = object; at !== null; at = Object.getPrototypeOf(at)) {
    const descriptor = Object.getOwnPropertyDescriptor(at, key);
    if (descriptor) {
      return descriptor;
    }
  }
  throw new Error(`Property ${String(key)} does not exist in this object`);
}

function spyOn(object, key, access) {
  const descriptor = descriptorOf(object, key);
  const original = access ? descriptor[access] : object[key];
  if (isMockFunction(original)) {
    return original;
  }
  if (typeof original !== 'function') {
    throw new Error(`Property ${String(key)} is not a function`);
  }
  const owned = Object.prototype.hasOwnProperty.call(object, key);
  const viaDescriptor = access || descriptor.get;
  const mock = create({
    restore: () => {
      if (viaDescriptor) {
        Object.defineProperty(object, key, descriptor);
      } else if (owned) {
        object[key] = original;
      } else {
        delete object[key];
      }
    }
  });
  if (viaDescriptor) {
    Object.defineProperty(object, key, {
      ...descriptor,
      ...(access ? { [access]: mock } : { get: () => mock })
    });
  } else {
    object[key] = mock;
  }
  return mock.mockImplementation(function forward(...args) {
    return original.apply(this, args);
  });
}

function replaceProperty(object, key, value) {
  const { configurable, get, set, value: original } = descriptorOf(object, key);
  if (!configurable || get || set || typeof original === 'function') {
    throw new Error(`Property ${String(key)} cannot be replaced`);
  }
  const owned = Object.prototype.hasOwnProperty.call(object, key);
  const restore = () => {
    restores.delete(restore);
    if (owned) {
      object[key] = original;
    } else {
      delete object[key];
    }
  };
  restores.add(restore);
  const replaced = {
    restore,
    replaceValue(next) {
      object[key] = next;
      return replaced;
    }
  };
  return replaced.replaceValue(value);
}

const BASES = [Object.prototype, Function.prototype, RegExp.prototype];
const FIXED = ['length', 'name', 'arguments', 'caller', 'prototype'];

/** A copy of a module whose functions do nothing and record their calls. */
function automock(value, seen = new Map()) {
  if (seen.has(value)) {
    return seen.get(value);
  }
  const callable = typeof value === 'function';
  if (!callable && (value === null || typeof value !== 'object')) {
    return value;
  }
  if (Array.isArray(value)) {
    return [];
  }
  const copy = callable
    ? create({ length: value.length, name: value.name })
    : {};
  seen.set(value, copy);
  const fill = (source, target) => {
    for (
      let at = source;
      at && !BASES.includes(at);
      at = Object.getPrototypeOf(at)
    ) {
      for (const key of Object.getOwnPropertyNames(at)) {
        const { get } = Object.getOwnPropertyDescriptor(at, key);
        const skip =
          key === 'constructor' ||
          (typeof at === 'function' && FIXED.includes(key));
        if (!skip && !(key in target) && (!get || at.__esModule)) {
          target[key] = automock(at[key], seen);
        }
      }
    }
  };
  fill(value, copy);
  if (callable && value.prototype) {
    fill(value.prototype, copy.prototype);
  }
  return copy;
}

module.exports = {
  automock,
  clearAllMocks: () => {
    states = new WeakMap();
  },
  fn,
  isMockFunction,
  replaceProperty,
  resetAllMocks: () => {
    states = new WeakMap();
    configs = new WeakMap();
  },
  restoreAllMocks: () => {
    const all = restores;
    restores = new Set();
    all.forEach((restore) => restore());
  },
  spyOn
};
