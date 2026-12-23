const Module = require('node:module');
const fs = require('node:fs');
const { basename, dirname, isAbsolute, join, parse } = require('node:path');
const mocker = require('./mocks.cjs');
const strict = require('./strict.cjs');
const timers = require('./timers.cjs');

const loadReal = Module._load;
const resolveReal = Module._resolveFilename;
const plainRequire = Module.prototype.require;
const TEST_NAMES = 'describe xdescribe fdescribe it fit xit test xtest beforeAll beforeEach afterEach afterAll expect jest';
const isFile = (path) =>
  fs.statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

module.exports = function createModules({
  root,
  compile,
  aliases,
  keepLoaded,
  replace,
  builtIn
}) {
  const kept = new Set(keepLoaded.map((path) => join(root, path)));
  const inRoot = {
    id: root,
    filename: join(root, 'x'),
    paths: Module._nodeModulePaths(root)
  };
  const isApp = (path) =>
    path.startsWith(`${root}/`) &&
    !path.includes('/node_modules/') &&
    !kept.has(path);
  let factories = new Map();
  let mocks = new Map();
  let vendorMocked = false;
  let sharedMocks = true;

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
      if (all ? !own.has(path) : isApp(path)) {
        delete Module._cache[path];
      }
    }
  };
  const own = new Set(Object.keys(Module._cache));

  const automock = (path, request, parent) => {
    const before = { ...Module._cache };
    const actual = loadReal(request, parent, false);
    for (const key of Object.keys(Module._cache)) {
      if (!before[key] && isApp(key)) {
        delete Module._cache[key];
      }
    }
    return mocker.automock(actual);
  };
  /** A stand-in the project wrote itself, in a `__mocks__` folder. */
  const manualMock = (path, request) => {
    const beside = isAbsolute(path) && !path.includes('/node_modules/');
    const base = beside
      ? join(dirname(path), '__mocks__', parse(basename(path)).name)
      : join(root, '__mocks__', request);
    return ['.ts', '.js'].map((end) => base + end).find(isFile);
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
          ? loadReal(byHand, parent, false)
          : automock(path, request, parent)
      );
    }
    return mocks.get(path);
  };

  Module._load = function load(request, parent, isMain) {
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
      if (!own && builtIn[request]) {
        return builtIn[request];
      }
    }
    const path = resolve(request, parent);
    if (factories.size) {
      if (factories.has(path)) {
        return requireMock(path, request, parent);
      }
    }
    return loadReal(request, parent, isMain);
  };

  const jestFor = (module) => {
    const setMock = (request, factory) => {
      const path = resolve(request, module);
      if (!sharedMocks && !isApp(path) && !vendorMocked) {
        vendorMocked = true;
        forget(true);
      }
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
      requireActual: (request) => loadReal(request, module, false),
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
        automock(resolve(request, module), request, module),
      setMock: (request, value) => setMock(request, () => value),
      setTimeout: chain((ms) => {
        api.testTimeout = ms;
      })
    });
    return jest;
  };

  Module._extensions['.ts'] = (module, path) => {
    const require = (request) => module.require(request);
    require.resolve = (request) => resolve(request, module);
    require.cache = Module._cache;
    require.main = process.mainModule;
    require.extensions = Module._extensions;
    compile(path).call(
      module.exports,
      module.exports,
      require,
      module,
      path,
      dirname(path),
      jestFor(module)
    );
  };

  const api = {
    testTimeout: 5000,
    rewired: () => Module.prototype.require !== plainRequire,
    /** A file of the project, or a package. */
    load: (path) => {
      const file = isAbsolute(path) ? path : join(root, path);
      return Module._load(isFile(file) ? file : path, inRoot, false);
    },
    loadSetup: (paths) => {
      sharedMocks = true;
      paths.forEach(api.load);
      sharedMocks = false;
    },
    reset: ({ vendor = false } = {}) => {
      timers.chained.useRealTimers();
      mocker.restoreAllMocks();
      factories = new Map();
      mocks = new Map();
      forget(vendor || vendorMocked);
      vendorMocked = false;
      api.testTimeout = 5000;
    },
    globalJest: jestFor(inRoot)
  };
  return api;
};
