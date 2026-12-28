const Module = require('node:module');
const { statSync } = require('node:fs');
const { basename, dirname, isAbsolute, join, parse, relative } = require('node:path');
const { Pending, settled } = require('./interop.cjs');
const mocker = require('./mocks.cjs');
const { ask, asked, openIndex, take, tell } = require('./passes.cjs');
const createPropertyTests = require('./prop.cjs');
const { withRequire } = require('./runtime.cjs');
const strict = require('./strict.cjs');
const timers = require('./timers.cjs');

const loadReal = Module._load;
const resolveReal = Module._resolveFilename;
const plainRequire = Module.prototype.require;
/** The real module, whatever mocks there are. */
const loadActual = (request, parent) => take(loadReal(request, parent, false));
const TEST_NAMES = 'describe xdescribe fdescribe it fit xit test xtest beforeAll beforeEach afterEach afterAll expect jest';
const isFile = (path) =>
  statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

/** What a `vi.mock` factory gave, as a module that knows its own exports. */
function asModule(value, request) {
  if (value === null || typeof value !== 'object') {
    throw new Error(
      `vi.mock("${request}") is not returning an object. Did you mean to return an object with a "default" key?`
    );
  }
  return new Proxy(value, {
    get(target, key) {
      if (key === '__esModule') {
        return true;
      }
      if (typeof key === 'string' && key !== 'then' && !(key in target)) {
        throw new Error(
          `[vitest] No "${key}" export is defined on the "${request}" mock. Did you forget to return it from "vi.mock"?`
        );
      }
      return Reflect.get(target, key);
    }
  });
}

module.exports = function createModules({
  root,
  compile,
  looksFor,
  stars,
  aliases,
  keepLoaded,
  replace,
  options,
  world,
  builtIn
}) {
  const kept = new Set(keepLoaded.map((path) => join(root, path)));
  const inRoot = {
    id: root,
    filename: join(root, 'x'),
    paths: Module._nodeModulePaths(root)
  };
  const isApp = (path) =>
    path !== '' &&
    !path.startsWith(__dirname) &&
    !path.includes('/node_modules/') &&
    !kept.has(path);
  let factories = new Map();
  let mocks = new Map();
  /** Files that waited at their top level and are ready now. */
  let finished = new Map();
  /** Factories of `vi.mock` that are still busy. */
  const waiting = new Map();
  let vitest;
  let entry;
  let vendorMocked = false;
  let sharedMocks = true;
  /** A package is loading, and with it the packages it needs. */
  let keeping = false;

  /** Where Node finds this path. `./a.js` may also mean `./a.ts`, and undefined means nowhere. */
  const locate = (path, parent, rest) => {
    const names = path.endsWith('.js')
      ? [path, `${path.slice(0, -3)}.ts`]
      : [path];
    for (const name of names) {
      try {
        return resolveReal.call(Module, name, parent, ...rest);
      } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') {
          throw error;
        }
      }
    }
    return undefined;
  };
  /** Where `tsconfig.json` says `@/money` may be. */
  const aliased = (request) =>
    aliases.flatMap(({ name, targets }) => {
      const [head, tail] = name.split('*');
      if (tail === undefined) {
        return request === name ? targets : [];
      }
      const star = request.slice(head.length, request.length - tail.length);
      return request === `${head}${star}${tail}`
        ? targets.map((target) => target.replace('*', () => star))
        : [];
    });
  Module._resolveFilename = (request, parent, ...rest) => {
    if (isApp(parent?.filename ?? '')) {
      const local = request.startsWith('.') || isAbsolute(request);
      const paths = local
        ? [request]
        : aliased(request).map((path) => join(root, path));
      for (const path of paths) {
        const found = locate(path, parent, rest);
        if (found) {
          return found;
        }
      }
    }
    return resolveReal.call(Module, request, parent, ...rest);
  };
  const resolve = (request, parent) => Module._resolveFilename(request, parent);
  const forget = (all) => {
    for (const path of Object.keys(Module._cache)) {
      if (!own.has(path) && (all || isApp(path))) {
        delete Module._cache[path];
      }
    }
  };
  const own = new Set(Object.keys(Module._cache));
  /** What Blood says a star gives does not count for a mock. */
  const starsOf = (index) => {
    const found = stars[relative(root, index)];
    const isMocked =
      factories.size > 0 && found?.files.some((file) => factories.has(join(root, file)));
    return isMocked ? undefined : found?.names;
  };
  tell(looksFor, starsOf);
  const vitests = new WeakMap();
  const bare = (request) => request.replace(/^node:/, '');
  /** `fs` and `node:fs` are one module. */
  const namesOf = (path) =>
    Module.isBuiltin(path) ? [bare(path), `node:${bare(path)}`] : [path];

  const automock = (request, parent, copy) => {
    const before = { ...Module._cache };
    const actual = loadActual(request, parent);
    for (const key of Object.keys(Module._cache)) {
      if (!before[key] && isApp(key)) {
        delete Module._cache[key];
      }
    }
    return copy(actual);
  };
  /** A stand-in the project wrote itself, in a `__mocks__` folder. */
  const manualMock = (path, request) => {
    const beside = isAbsolute(path) && !path.includes('/node_modules/');
    const base = beside
      ? join(dirname(path), '__mocks__', parse(basename(path)).name)
      : join(root, '__mocks__', request);
    const files = ['.ts', '.js'].map((end) => base + end);
    files.forEach(looksFor);
    return files.find(isFile);
  };
  const requireMock = (path, request, parent) => {
    if (!mocks.has(path)) {
      const factory = factories.get(path);
      const byHand = manualMock(path, request);
      mocks.set(
        path,
        factory
          ? factory()
          : byHand
          ? loadActual(byHand, parent)
          : automock(request, parent, mocker.automock)
      );
    }
    return mocks.get(path);
  };

  /** Mocks of Vitest: modules with `default`, and factories that may take their time. */
  const requireVitestMock = (path, request, parent) => {
    const { factory, spy, raw = request } = factories.get(path) ?? {};
    if (mocks.has(path)) {
      return mocks.get(path);
    }
    const keep = (value) => {
      mocks.set(path, value);
      return value;
    };
    if (!factory) {
      const byHand = spy ? undefined : manualMock(path, bare(request));
      const copy = (actual) =>
        Object.assign(vitest.copy({ ...__star(actual) }, spy), {
          __esModule: true
        });
      return keep(
        byHand ? __star(loadActual(byHand, parent)) : automock(request, parent, copy)
      );
    }
    if (waiting.has(path)) {
      throw new Pending(waiting.get(path));
    }
    const value = factory();
    if (typeof value?.then !== 'function') {
      return keep(asModule(value, raw));
    }
    const promise = value.then(
      (ready) => keep(asModule(ready, raw)),
      (error) => {
        mocks.delete(path);
        throw error;
      }
    );
    const done = promise.finally(() => waiting.delete(path));
    done.catch(() => undefined);
    waiting.set(path, done);
    throw new Pending(done);
  };

  const load = (request, parent, isMain) => {
    if (request === '@jest/globals') {
      return Object.fromEntries(
        TEST_NAMES.split(' ').map((name) => [name, globalThis[name]])
      );
    }
    if (isApp(parent?.filename ?? '')) {
      const own = replace[request];
      if (own && own !== request) {
        return api.load(own);
      }
      if (!own && request === 'vitest') {
        return vitestFor(parent).exports;
      }
      if (!own && request === '@fast-check/vitest') {
        const { test } = vitestFor(parent).exports;
        return createPropertyTests(builtIn['fast-check'], test, vitest.again);
      }
      if (!own && builtIn[request]) {
        return builtIn[request];
      }
    }
    const path = resolve(request, parent);
    if (factories.size) {
      const { ofVitest } = factories.get(path) ?? {};
      if (ofVitest && isApp(parent?.filename ?? '')) {
        return requireVitestMock(path, request, parent);
      }
      if (factories.has(path) && !ofVitest) {
        return requireMock(path, request, parent);
      }
    }
    if (keeping || Module._cache[path] || isApp(path) || Module.isBuiltin(path)) {
      return loadReal(request, parent, isMain);
    }
    keeping = true;
    try {
      return world.keep(() => loadReal(request, parent, isMain));
    } finally {
      keeping = false;
    }
  };
  Module._load = (request, parent, isMain) => {
    const names = asked();
    return take(load(request, parent, isMain), names);
  };

  const jestFor = (module) => {
    const setMock = (request, factory) => {
      const path = resolve(request, module);
      if (!sharedMocks && !isApp(path) && !vendorMocked) {
        vendorMocked = true;
        forget(true);
      }
      looksFor(path);
      factories.set(path, factory);
      mocks.delete(path);
      return jest;
    };
    const unset = (request) => {
      factories.delete(resolve(request, module));
      return jest;
    };
    const chain = (work) => (...args) => {
      work(...args);
      return jest;
    };
    const jest = Object.assign(Object.create(strict('jest.')), {
      ...timers.plain,
      ...Object.fromEntries(
        Object.entries(timers.chained).map(([name, work]) => [name, chain(work)])
      ),
      fn: mocker.fn,
      spyOn: mocker.spyOn,
      replaceProperty: mocker.replaceProperty,
      mocked: (value) => value,
      isMockFunction: mocker.isMockFunction,
      mock: setMock,
      doMock: setMock,
      unmock: unset,
      dontMock: unset,
      requireActual: (request) => loadActual(request, module),
      requireMock: (request) =>
        requireMock(resolve(request, module), request, module),
      resetModules: chain(() => {
        mocks = new Map();
        forget(false);
      }),
      isolateModules: chain((work) => {
        const outer = { mocks, cache: { ...Module._cache } };
        mocks = new Map();
        forget(false);
        try {
          work();
        } finally {
          forget(false);
          mocks = outer.mocks;
          Object.assign(Module._cache, outer.cache);
        }
      }),
      clearAllMocks: chain(() => mocker.clearAllMocks()),
      resetAllMocks: chain(() => mocker.resetAllMocks()),
      restoreAllMocks: chain(() => mocker.restoreAllMocks()),
      createMockFromModule: (request) =>
        automock(request, module, mocker.automock),
      setMock: (request, value) => setMock(request, () => value),
      setTimeout: chain((ms) => {
        api.testTimeout = ms;
      })
    });
    return jest;
  };

  /** The calls of `vi` that load files, seen from one file. */
  const vitestFor = (module) => {
    const found = vitests.get(module);
    if (found?.vitest === vitest) {
      return found;
    }
    const actual = (request) =>
      settled(() => __star(loadActual(request, module)));
    const set = (request, given) => {
      const path = resolve(request, module);
      looksFor(path);
      const options =
        typeof given === 'function'
          ? { factory: () => given(async () => actual(request)) }
          : { spy: given?.spy };
      for (const name of namesOf(path)) {
        factories.set(name, { ...options, raw: request, ofVitest: true });
        mocks.delete(name);
      }
    };
    const unset = (request) =>
      namesOf(resolve(request, module)).forEach((name) => {
        factories.delete(name);
        mocks.delete(name);
      });
    const calls = {
      chained: {
        mock: set,
        unmock: unset,
        doUnmock: unset,
        resetModules: () => {
          finished = new Map();
          forget(false);
        }
      },
      plain: {
        doMock: (request, given) => {
          set(request, given);
          return Symbol.dispose
            ? { [Symbol.dispose]: () => unset(request) }
            : {};
        },
        importActual: async (request) => actual(request),
        importMock: async (request) =>
          settled(() => requireVitestMock(resolve(request, module), request, module))
      }
    };
    const own = { vitest, exports: vitest.exportsFor(calls) };
    vitests.set(module, own);
    return own;
  };

  Module._extensions['.ts'] = (module, path) => {
    if (finished.has(path)) {
      module.exports = finished.get(path);
      return;
    }
    withRequire(module);
    const require = (request, ...names) => ask(module, request, names);
    require.resolve = (request) => resolve(request, module);
    require.cache = Module._cache;
    require.main = process.mainModule;
    require.extensions = Module._extensions;
    const { run, saysJest } = compile(path, openIndex());
    const later = run.call(
      module.exports,
      module.exports,
      require,
      module,
      path,
      dirname(path),
      saysJest ? jestFor(module) : undefined
    );
    if (later && path === entry?.path) {
      entry.later = later;
    } else if (later) {
      const done = later.then(() => void finished.set(path, module.exports));
      done.catch(() => undefined);
      throw new Pending(done);
    }
  };

  const api = {
    testTimeout: options.testTimeout ?? 5000,
    /** What a Jest config may ask for before each test. */
    freshen: () => {
      if (options.restoreMocks) {
        mocker.restoreAllMocks();
      }
      if (options.mockReset) {
        mocker.resetAllMocks();
      } else if (options.clearMocks) {
        mocker.clearAllMocks();
      }
    },
    rewired: () => Module.prototype.require !== plainRequire,
    /** A file of the project, or a package. */
    load: (path) => {
      const file = isAbsolute(path) ? path : join(root, path);
      return Module._load(isFile(file) ? file : path, inRoot, false);
    },
    /** A file no other file asked for: it may wait at its top level. */
    async enter(path) {
      entry = { path: join(root, path) };
      await settled(() => api.load(path));
      await entry.later;
    },
    async loadSetup(paths) {
      sharedMocks = true;
      for (const path of paths) {
        await api.enter(path);
      }
      sharedMocks = false;
    },
    useVitest(next) {
      vitest = next;
      return vitestFor(inRoot).exports;
    },
    reset: ({ vendor = false } = {}) => {
      timers.chained.useRealTimers();
      mocker.restoreAllMocks();
      factories = new Map();
      mocks = new Map();
      finished = new Map();
      waiting.clear();
      forget(vendor || vendorMocked);
      vendorMocked = false;
      api.testTimeout = options.testTimeout ?? 5000;
    },
    globalJest: jestFor(inRoot)
  };
  return api;
};
