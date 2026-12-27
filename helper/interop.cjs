const { pathToFileURL } = require('node:url');
const { dirname } = require('node:path');
const { ask } = require('./passes.cjs');
const { environment } = require('./vitest.cjs');

/** Thrown by a load that has to wait first. Trying again after `promise` works. */
class Pending extends Error {
  constructor(promise) {
    super('This file waits at its top level, so it can only be imported, not required');
    this.promise = promise;
  }
}
/** The result of `work`, or a promise of it when it has to wait. */
function settled(work) {
  try {
    return work();
  } catch (error) {
    if (!(error instanceof Pending)) {
      throw error;
    }
    return error.promise.then(() => settled(work));
  }
}

function bind(target, source, key) {
  const found = Object.getOwnPropertyDescriptor(source, key);
  const live =
    found &&
    ('get' in found
      ? source.__esModule
      : !found.writable && !found.configurable);
  Object.defineProperty(
    target,
    key,
    live
      ? { ...found, configurable: true }
      : { configurable: true, enumerable: true, get: () => source[key] }
  );
}

/** What the translated files call for `import * as a`, `import a`, `export *` and `import.meta`. */
Object.assign(globalThis, {
  __star(source) {
    if (source?.__esModule) {
      return source;
    }
    const all = {};
    for (const key of Object.getOwnPropertyNames(Object(source ?? {}))) {
      if (key !== 'default') {
        bind(all, source, key);
      }
    }
    return Object.defineProperty(all, 'default', {
      enumerable: true,
      value: source
    });
  },
  __default: (source) => (source?.__esModule ? source : { default: source }),
  __everything(source, exports) {
    for (const key in source) {
      if (key !== 'default' && !Object.hasOwn(exports, key)) {
        bind(exports, source, key);
      }
    }
  },
  __meta: (filename) => ({
    filename,
    dirname: dirname(filename),
    url: pathToFileURL(filename).href,
    env: environment
  }),
  /** An import in a file that may wait: the module, or a promise while a mock is still being made. */
  __need: (module, name, ...names) => settled(() => ask(module, name, names)),
  /** `import(name)`. */
  __load: (module, name) => settled(() => __star(module.require(name))),
  /** Runs a file whose top level may wait. It stays in step until something really has to wait. */
  __run(module, body) {
    const lines = body.call(module.exports);
    const waits = (value) => typeof value?.then === 'function';
    const later = async (first) => {
      let value = first;
      for (;;) {
        const [failed, result] = await Promise.resolve(value).then(
          (ready) => [false, ready],
          (error) => [true, error]
        );
        const step = failed ? lines.throw(result) : lines.next(result);
        if (step.done) {
          return;
        }
        value = step.value;
      }
    };
    let step = lines.next();
    while (!step.done) {
      if (waits(step.value)) {
        return later(step.value);
      }
      step = lines.next(step.value);
    }
    return undefined;
  }
});

module.exports = { Pending, settled };
